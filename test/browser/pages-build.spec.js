import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { buildPages } from '../../scripts/build-pages.js';

let fixture;
let publicRoot;
test.beforeAll(async () => {
	fixture = await mkdtemp(join(tmpdir(), 'tabbed-pages-browser-'));
	for (const file of [
		'examples',
		'demo',
		'package.json',
		'README.md',
		'LICENSE',
		'index.js',
		'define.js',
		'tabbed-interface.js',
		'custom-elements.json',
	])
		await cp(
			fileURLToPath(new URL(`../../${file}`, import.meta.url)),
			join(fixture, file),
			{ recursive: true },
		);
	publicRoot = await buildPages({ cwd: fixture });
});
test.afterAll(async () => {
	if (fixture) await rm(fixture, { recursive: true, force: true });
});

async function serve(page) {
	const missing = [];
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.route(
		/https:\/\/(?:cdn\.jsdelivr\.net|esm\.sh|unpkg\.com)\//,
		(route) => route.abort(),
	);
	await page.route('http://tabbed-pages.test/**', async (route) => {
		const path = new URL(route.request().url()).pathname.slice(1);
		let body;
		try {
			body = await readFile(join(publicRoot, path));
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
			missing.push(path);
			await route.fulfill({ status: 404, body: 'Not found' });
			return;
		}
		await route.fulfill({
			body,
			contentType: {
				'.js': 'text/javascript',
				'.css': 'text/css',
				'.html': 'text/html',
			}[extname(path)],
		});
	});
	return { missing, errors };
}

test('the isolated public stage supports keyboard selection and retains the delivery draft', async ({
	page,
}) => {
	const evidence = await serve(page);
	await page.setViewportSize({ width: 1400, height: 900 });
	await page.goto('http://tabbed-pages.test/demo/index.html');
	const tabs = page.locator('#basic-use tabbed-interface').getByRole('tab');
	await tabs.first().focus();
	await page.keyboard.press('ArrowRight');
	await expect(tabs.nth(1)).toBeFocused();
	await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Enter');
	await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
	const mode = page.getByLabel('View sections');
	await expect(mode).toBeVisible();
	await mode.selectOption('linear');
	await page.getByLabel('Delivery note').fill('Leave at reception');
	await mode.selectOption('tabs');
	await page
		.locator('#presentation-example')
		.getByRole('tab', { name: 'Delivery', exact: true })
		.click();
	await expect(page.getByLabel('Delivery note')).toHaveValue(
		'Leave at reception',
	);
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page.locator('#programmatic-output')).toContainText(
		'Current tab: 1',
	);
	expect(evidence).toEqual({ missing: [], errors: [] });
});

test('staged CDN pages keep native sections when optional remote modules fail', async ({
	page,
}) => {
	const evidence = await serve(page);
	for (const file of ['esm.html', 'unpkg.html']) {
		await page.goto(`http://tabbed-pages.test/demo/${file}`);
		await expect(page.getByRole('tab')).toHaveCount(0);
		for (const heading of await page
			.locator('.demo tabbed-interface > h2')
			.all())
			await expect(heading).toBeVisible();
		await expect(page.locator('pre code')).toContainText(
			'tabbed-interface',
		);
		await expect(page.locator('[data-demo-tabs]')).toHaveCount(0);
	}
	expect(evidence).toEqual({ missing: [], errors: [] });
});

test('copied catalog controls respect hidden without the private demo shell', async ({
	page,
}) => {
	const catalog = JSON.parse(
		await readFile(
			new URL('../../examples/catalog.json', import.meta.url),
			'utf8',
		),
	);
	const example = catalog.examples.find(
		({ id }) => id === 'select-with-methods',
	);
	await page.route('**/standalone-methods-fixture', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Standalone selection controls</title><style>${catalog.styles}\n${example.styles}</style><body>${example.html}</body></html>`,
		}),
	);
	await page.goto('/standalone-methods-fixture');
	const controls = page.locator('#selection-controls');
	await expect(controls).toBeHidden();
	const cleanup = await page.evaluateHandle(async () => {
		await import(new URL('/define.js', window.location.href).href);
		const { mount } = await import(
			new URL(
				'/examples/select-with-methods/behavior.js',
				window.location.href,
			).href
		);
		let dispose = mount(document);
		return {
			dispose: () => dispose(),
			remount: () => {
				dispose = mount(document);
			},
		};
	});
	try {
		await expect(controls).toBeVisible();
		await controls
			.getByRole('button', { name: 'Next', exact: true })
			.click();
		await expect(page.locator('#programmatic-output')).toContainText(
			'Current tab: 1',
		);
		await cleanup.evaluate((behavior) => behavior.dispose());
		await expect(controls).toBeHidden();
		await page.getByRole('tab', { name: 'Panel C', exact: true }).click();
		await cleanup.evaluate((behavior) => behavior.remount());
		await expect(page.locator('#programmatic-output')).toContainText(
			'Current tab: 2',
		);
		await cleanup.evaluate((behavior) => behavior.dispose());
		await expect(controls).toBeHidden();
	} finally {
		await cleanup.dispose();
	}
});
