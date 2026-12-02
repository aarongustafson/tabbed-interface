import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { expectNativeFocus, readDemoStyles } from './demo-fixture.js';

test.beforeEach(async ({ page }) => {
	await page.route(
		'https://cdn.jsdelivr.net/npm/microlighter@2.2.0/dist/**',
		(route) => route.abort(),
	);
});

const source = await readFile(
	new URL('../../tabbed-interface.js', import.meta.url),
	'utf8',
);
const demoCSS = await readDemoStyles();
const definitionSource = await readFile(
	new URL('../../define.js', import.meta.url),
	'utf8',
);
const tokens = [
	'Canvas',
	'CanvasText',
	'ButtonFace',
	'ButtonText',
	'Field',
	'FieldText',
];
// The first 19 palettes cover the study's 62 observations. The last entry
// substitutes the captured low-contrast dark Button pair into a dark palette.
// Substitution checks authored CSS, not actual forced-color repainting.
const palettes = [
	['#ffffff', '#000000', '#efefef', '#000000', '#ffffff', '#000000'],
	['#121212', '#ffffff', '#6b6b6b', '#ffffff', '#3b3b3b', '#ffffff'],
	['#ffffff', '#000000', '#e9e9ed', '#000000', '#ffffff', '#000000'],
	['#1c1b22', '#fbfbfe', '#2b2a33', '#fbfbfe', '#2b2a33', '#fbfbfe'],
	['#ffffff', '#000000', '#c0c0c0', '#000000d8', '#ffffff', '#000000d8'],
	['#1e1e1e', '#ffffff', '#ffffff3f', '#ffffffd8', '#ffffff3f', '#ffffffd8'],
	['#ffffff', '#000000', '#f0f0f0', '#000000', '#ffffff', '#000000'],
	['#202020', '#ffffff', '#202020', '#ffffff', '#202020', '#ffffff'],
	['#fffaef', '#3d3d3d', '#fffaef', '#202020', '#fffaef', '#3d3d3d'],
	['#2d3236', '#ffffff', '#2d3236', '#b6f6f0', '#2d3236', '#ffffff'],
	['#000000', '#ffffff', '#000000', '#ffee32', '#000000', '#ffffff'],
	['#000000', '#ffffff', '#000000', '#ffee32', '#000000', '#ffee32'],
	['#2d3236', '#ffffff', '#2d3236', '#b6f6f0', '#2d3236', '#b6f6f0'],
	['#fffaef', '#3d3d3d', '#fffaef', '#202020', '#fffaef', '#202020'],
	['#ffffff', '#000000', '#c0c0c0', '#000000', '#ffffff', '#000000'],
	['#000000', '#ffffff', '#c0c0c0', '#000000', '#ffffff', '#000000'],
	['#ffffff', '#000000', '#ffffff', '#000000d8', '#ffffff', '#000000d8'],
	['#282828', '#ffffff', '#202020', '#ffffff', '#202020', '#ffffff'],
	['#202020', '#ffffff', '#00000000', '#ffffff', '#00000000', '#ffffff'],
	['#121212', '#ffffff', '#393939', '#000000', '#3b3b3b', '#ffffff'],
];

function substitute(css, palette) {
	const colors = Object.fromEntries(
		tokens.map((token, index) => [token, palette[index]]),
	);
	return css.replace(
		/\b(CanvasText|Canvas|ButtonFace|ButtonText|FieldText|Field)\b/g,
		(token) => colors[token],
	);
}

async function measurements(locator) {
	return locator.evaluate((element) => {
		const context = document.createElement('canvas').getContext('2d');
		if (!context) throw new Error('Canvas measurement unavailable.');
		const pixel = () => [...context.getImageData(0, 0, 1, 1).data];
		const paint = (color) => {
			context.fillStyle = color;
			context.fillRect(0, 0, 1, 1);
			return pixel();
		};
		const parent = (node) =>
			node.assignedSlot || node.parentElement || node.getRootNode().host;
		const background = (node) => {
			context.clearRect(0, 0, 1, 1);
			const ancestors = [];
			for (; node; node = parent(node)) ancestors.unshift(node);
			for (const ancestor of ancestors) {
				const style = getComputedStyle(ancestor);
				paint(style.backgroundColor);
				if (style.backgroundImage !== 'none') {
					const wash = style.backgroundImage.match(
						/^linear-gradient\((.+), \1\)$/,
					);
					if (!wash)
						throw new Error(
							`Unsupported background: ${style.backgroundImage}`,
						);
					paint(wash[1]);
				}
			}
			if (pixel()[3] !== 255)
				throw new Error('Expected opaque measurement surface.');
			return pixel();
		};
		const luminance = (rgb) =>
			rgb.slice(0, 3).reduce((sum, channel, index) => {
				const value = channel / 255;
				return (
					sum +
					(value <= 0.04045
						? value / 12.92
						: ((value + 0.055) / 1.055) ** 2.4) *
						[0.2126, 0.7152, 0.0722][index]
				);
			}, 0);
		const ratio = (a, b) => {
			const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
			return (values[0] + 0.05) / (values[1] + 0.05);
		};
		const style = getComputedStyle(element);
		const fill = background(element);
		const foreground = paint(style.color);
		const surround = background(parent(element));
		const border = paint(style.borderTopColor);
		const paintsBorder =
			parseFloat(style.borderTopWidth) > 0 &&
			!['none', 'hidden'].includes(style.borderTopStyle);
		return {
			text: ratio(foreground, fill),
			boundary: Math.max(
				ratio(fill, surround),
				paintsBorder ? ratio(border, surround) : 1,
			),
		};
	});
}

async function fixture(page, attributes = '') {
	await page.goto('/test/browser/colors.html');
	if (attributes)
		await page
			.locator('tabbed-interface')
			.evaluate((host, name) => host.setAttribute(name, ''), attributes);
	await expect(page.locator('tabbed-interface')).toHaveAttribute(
		'data-layout',
		'tabs',
	);
	return page.locator('tabbed-interface');
}

test('hover uses a complete control pair instead of inheriting the host foreground', async ({
	page,
}) => {
	const host = await fixture(page);
	await host.evaluate((element) => {
		element.style.color = 'rgb(255, 255, 255)';
	});
	const tab = host.getByRole('tab').nth(1);
	await tab.hover();
	const colors = await tab.evaluate((element) => {
		const probe = document.createElement('button');
		probe.style.color = 'CanvasText';
		document.body.append(probe);
		const expected = getComputedStyle(probe).color;
		probe.remove();
		return { actual: getComputedStyle(element).color, expected };
	});
	expect(colors.actual).toBe(colors.expected);
	expect((await measurements(tab)).text).toBeGreaterThanOrEqual(4.5);
});

for (const scheme of ['light', 'dark']) {
	test(`${scheme}: default panels match selected tabs on a contrasting parent surface`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: scheme });
		const host = await fixture(page);
		await host.evaluate((element, colorScheme) => {
			element.presentation = 'tabs';
			element.parentElement.style.backgroundColor =
				colorScheme === 'light'
					? 'rgb(20, 20, 20)'
					: 'rgb(240, 240, 240)';
			element.parentElement.style.color =
				colorScheme === 'light' ? 'white' : 'black';
		}, scheme);
		const canvas = await host.evaluate((element) => {
			const probe = document.createElement('div');
			probe.style.backgroundColor = 'Canvas';
			element.parentElement.append(probe);
			const color = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return color;
		});
		await expect(page.locator('body')).not.toHaveCSS(
			'background-color',
			canvas,
		);
		for (const tab of await host.getByRole('tab').all()) {
			await tab.click();
			await expect(tab).toHaveCSS('background-color', canvas);
			await expect(host.getByRole('tabpanel')).toHaveCSS(
				'background-color',
				canvas,
			);
			expect(
				(await measurements(host.getByRole('tabpanel'))).text,
			).toBeGreaterThanOrEqual(4.5);
			expect(
				(await measurements(host.locator('p:visible'))).text,
			).toBeGreaterThanOrEqual(4.5);
		}
	});

	test(`${scheme}: panel foreground overrides and transparent, linear, and print inheritance`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: scheme });
		const host = await fixture(page);
		await host.evaluate((element) => {
			element.presentation = 'tabs';
			element.parentElement.style.backgroundColor = 'rgb(20, 20, 20)';
			element.parentElement.style.color = 'rgb(240, 240, 240)';
			element.style.setProperty(
				'--tabbed-interface-tabpanel-background',
				'rgb(20, 20, 20)',
			);
			element.style.setProperty(
				'--tabbed-interface-tabpanel-color',
				'rgb(230, 240, 250)',
			);
		});
		const panel = host.getByRole('tabpanel');
		await expect(panel).toHaveCSS('color', 'rgb(230, 240, 250)');
		await expect(host.locator('p:visible')).toHaveCSS(
			'color',
			'rgb(230, 240, 250)',
		);
		const partStyle = await page.addStyleTag({
			content:
				'tabbed-interface::part(tabpanel) { color: rgb(250, 240, 230); }',
		});
		await expect(panel).toHaveCSS('color', 'rgb(250, 240, 230)');
		await partStyle.evaluate((element) => element.remove());
		await host.evaluate((element) => {
			element.style.setProperty(
				'--tabbed-interface-tabpanel-background',
				'transparent',
			);
			element.style.setProperty(
				'--tabbed-interface-tabpanel-color',
				'currentColor',
			);
		});
		await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		await expect(panel).toHaveCSS('color', 'rgb(240, 240, 240)');
		expect(
			(await measurements(host.locator('p:visible'))).text,
		).toBeGreaterThanOrEqual(4.5);
		await host.evaluate((element) => {
			element.style.setProperty(
				'--tabbed-interface-tabpanel-color',
				'red',
			);
			element.style.setProperty(
				'--tabbed-interface-tabpanel-background',
				'blue',
			);
			element.presentation = 'linear';
		});
		await expect(host).toHaveAttribute('data-layout', 'linear');
		for (const linearPanel of await host.locator('[data-panel]').all()) {
			await expect(linearPanel).toHaveCSS(
				'background-color',
				'rgba(0, 0, 0, 0)',
			);
			await expect(linearPanel).toHaveCSS('color', 'rgb(240, 240, 240)');
		}
		await host.evaluate((element) => {
			element.presentation = 'tabs';
		});
		await expect(host).toHaveAttribute('data-layout', 'tabs');
		await page.emulateMedia({ media: 'print' });
		for (const printPanel of await host.locator('[data-panel]').all()) {
			await expect(printPanel).toHaveCSS(
				'background-color',
				'rgba(0, 0, 0, 0)',
			);
			await expect(printPanel).toHaveCSS('color', 'rgb(240, 240, 240)');
		}
	});

	test(`${scheme}: background hooks stay independent and linear panels stay transparent`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: scheme });
		const host = await fixture(page);
		const selected = host.getByRole('tab', { selected: true });
		const panel = host.getByRole('tabpanel');
		const canvas = await selected.evaluate(
			(element) => getComputedStyle(element).backgroundColor,
		);
		await host.evaluate((element) => {
			element.presentation = 'tabs';
			element.parentElement.style.backgroundColor = 'rgb(90, 120, 150)';
			element.style.setProperty(
				'--tabbed-interface-tab-active-background',
				'rgb(12, 34, 56)',
			);
		});
		await expect(selected).toHaveCSS('background-color', 'rgb(12, 34, 56)');
		await expect(panel).toHaveCSS('background-color', canvas);
		await host.evaluate((element) => {
			element.style.removeProperty(
				'--tabbed-interface-tab-active-background',
			);
			element.style.setProperty(
				'--tabbed-interface-tabpanel-background',
				'rgb(65, 43, 21)',
			);
		});
		await expect(selected).toHaveCSS('background-color', canvas);
		await expect(panel).toHaveCSS('background-color', 'rgb(65, 43, 21)');
		await host.evaluate((element) => {
			element.style.setProperty(
				'--tabbed-interface-tab-active-background',
				'rgb(12, 34, 56)',
			);
		});
		await expect(selected).toHaveCSS('background-color', 'rgb(12, 34, 56)');
		await expect(panel).toHaveCSS('background-color', 'rgb(65, 43, 21)');
		await host.evaluate((element) => {
			element.style.setProperty(
				'--tabbed-interface-tabpanel-background',
				'transparent',
			);
		});
		await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		for (const background of [null, 'rgb(65, 43, 21)']) {
			await host.evaluate((element, value) => {
				if (value)
					element.style.setProperty(
						'--tabbed-interface-tabpanel-background',
						value,
					);
				else
					element.style.removeProperty(
						'--tabbed-interface-tabpanel-background',
					);
				element.presentation = 'linear';
			}, background);
			await expect(host).toHaveAttribute('data-layout', 'linear');
			for (const linearPanel of await host
				.locator('[data-panel]')
				.all()) {
				await expect(linearPanel).toBeVisible();
				await expect(linearPanel).toHaveCSS(
					'background-color',
					'rgba(0, 0, 0, 0)',
				);
			}
			await host.evaluate((element) => {
				element.presentation = 'tabs';
			});
			await expect(panel).toHaveCSS(
				'background-color',
				background || canvas,
			);
		}
	});

	test(`${scheme}: live tab variants and page controls retain unclipped native focus`, async ({
		page,
		browserName,
	}) => {
		await page.emulateMedia({ colorScheme: scheme });
		await page.setViewportSize({ width: 1600, height: 1000 });
		await page.goto('/demo/index.html');
		await page.keyboard.press(
			browserName === 'webkit' && process.platform === 'darwin'
				? 'Alt+Tab'
				: 'Tab',
		);
		for (const control of [
			page.locator('.controls button').first(),
			page.locator('tabbed-interface').first().getByRole('tab').first(),
			page.locator('tabbed-interface.pills').getByRole('tab').first(),
			page.locator('tabbed-interface.minimal').getByRole('tab').first(),
		]) {
			await expectNativeFocus(control);
		}
	});

	test(`${scheme}: selected tabs omit the forced-color underline`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: scheme, forcedColors: 'none' });
		const host = await fixture(page);
		await expect(host.getByRole('tab', { selected: true })).toHaveCSS(
			'text-decoration-line',
			'none',
		);
		await host.getByRole('tab').nth(1).click();
		await expect(host.getByRole('tab', { selected: true })).toHaveCSS(
			'text-decoration-line',
			'none',
		);
	});
}

test('selection is metric-stable, native focus remains available, and focus hooks work', async ({
	page,
}) => {
	const host = await fixture(page);
	const tabs = host.getByRole('tab');
	const first = tabs.first();
	await expect(first).toHaveCSS('text-decoration-line', 'none');
	const before = await first.boundingBox();
	await tabs.nth(1).click();
	await expect(first).toHaveCSS('text-decoration-line', 'none');
	await expect(tabs.nth(1)).toHaveCSS('text-decoration-line', 'none');
	const after = await first.boundingBox();
	expect(after.width).toBe(before.width);
	expect(after.height).toBe(before.height);
	await tabs.nth(1).focus();
	await page.keyboard.press('ArrowRight');
	await expect(tabs.nth(2)).toBeFocused();
	await expectNativeFocus(tabs.nth(2));
	await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Enter');
	await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
	await host.evaluate((element) => {
		element.style.setProperty(
			'--tabbed-interface-tab-focus-outline',
			'3px solid rgb(80, 20, 120)',
		);
	});
	await expect(tabs.nth(2)).toHaveCSS('outline-width', '3px');
	await expect(tabs.nth(2)).toHaveCSS('outline-color', 'rgb(80, 20, 120)');
});

test('study and captured palettes retain tab text and boundaries in resting, hover, and selected states', async ({
	page,
}) => {
	const host = await fixture(page);
	await page.locator('body').evaluate((body) => {
		body.dataset.demoPage = 'full';
	});
	for (const [index, palette] of palettes.entries()) {
		const style = await page.addStyleTag({
			content: substitute(demoCSS, palette),
		});
		await host.evaluate(
			(element, css) => {
				element.shadowRoot.querySelector('style').textContent = css;
			},
			substitute(source.match(/<style>([\s\S]*?)<\/style>/)[1], palette),
		);
		for (const selectedIndex of [0, 1]) {
			await host.evaluate((element, value) => {
				element.activeIndex = value;
			}, selectedIndex);
			for (const tab of await host.getByRole('tab').all()) {
				expect(
					(await measurements(tab)).text,
					`palette ${index}: tab`,
				).toBeGreaterThanOrEqual(4.5);
				expect(
					(await measurements(tab)).boundary,
					`palette ${index}: boundary`,
				).toBeGreaterThanOrEqual(3);
				await tab.hover();
				expect(
					(await measurements(tab)).text,
					`palette ${index}: hover`,
				).toBeGreaterThanOrEqual(4.5);
				await tab.focus();
				expect(
					(await measurements(tab)).text,
					`palette ${index}: focus`,
				).toBeGreaterThanOrEqual(4.5);
			}
		}
		await style.evaluate((element) => element.remove());
	}
});

for (const [index, palette] of palettes.entries()) {
	test(`palette ${index} retains paired demo controls, supporting text and themed tabs`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1400, height: 900 });
		await page.goto('/demo/index.html');
		await expect(page.locator('tabbed-interface.pills')).toHaveAttribute(
			'data-layout',
			'tabs',
		);
		const componentCSS = source.match(/<style>([\s\S]*?)<\/style>/)[1];
		const style = await page.addStyleTag({
			content: substitute(demoCSS, palette),
		});
		await page.locator('tabbed-interface').evaluateAll(
			(hosts, css) => {
				for (const host of hosts)
					host.shadowRoot.querySelector('style').textContent = css;
			},
			substitute(componentCSS, palette),
		);
		for (const selector of [
			'.controls button',
			'.status',
			'.output',
			'footer',
			'.demo-section > p',
		]) {
			for (const element of await page.locator(selector).all())
				expect(
					(await measurements(element)).text,
					`palette ${index}: ${selector}`,
				).toBeGreaterThanOrEqual(4.5);
		}
		for (const variant of ['.pills', '.minimal']) {
			const host = page.locator(`tabbed-interface${variant}`);
			for (const tab of await host.getByRole('tab').all()) {
				expect(
					(await measurements(tab)).text,
					`palette ${index}: ${variant}`,
				).toBeGreaterThanOrEqual(4.5);
				await tab.hover();
				expect(
					(await measurements(tab)).text,
					`palette ${index}: ${variant} hover`,
				).toBeGreaterThanOrEqual(4.5);
			}
			expect(
				(await measurements(host.getByRole('tabpanel'))).text,
				`palette ${index}: panel`,
			).toBeGreaterThanOrEqual(4.5);
		}
		await style.evaluate((element) => element.remove());
	});
}

test('custom normal, hover and active color pairs retain precedence', async ({
	page,
}) => {
	const host = await fixture(page);
	await host.evaluate((element) => {
		element.style.cssText =
			'--tabbed-interface-tab-background:#fff;--tabbed-interface-tab-color:#202020;--tabbed-interface-tab-hover-background:#173f63;--tabbed-interface-tab-hover-color:#fff;--tabbed-interface-tab-active-background:#202020;--tabbed-interface-tab-active-color:#fff;';
	});
	const tabs = host.getByRole('tab');
	await tabs.nth(1).hover();
	await expect(tabs.nth(1)).toHaveCSS('background-color', 'rgb(23, 63, 99)');
	await expect(tabs.nth(1)).toHaveCSS('color', 'rgb(255, 255, 255)');
	await tabs.nth(1).click();
	await expect(tabs.nth(1)).toHaveCSS('background-color', 'rgb(32, 32, 32)');
	expect((await measurements(tabs.nth(1))).text).toBeGreaterThanOrEqual(4.5);
});

test('forced colors retain automatic adjustment, separate selection and keyboard focus', async ({
	page,
	browserName,
}) => {
	test.skip(
		browserName !== 'chromium',
		'Only Chromium supports forced-color emulation.',
	);
	await page.emulateMedia({ forcedColors: 'active' });
	const host = await fixture(page, 'tablist-after');
	await host.evaluate((element) => {
		element.parentElement.style.backgroundColor = 'rgb(90, 120, 150)';
	});
	const tabs = host.getByRole('tab');
	const background = await tabs
		.first()
		.evaluate((element) => getComputedStyle(element).backgroundColor);
	await expect(host.getByRole('tabpanel')).toHaveCSS(
		'background-color',
		background,
	);
	await expect(host.getByRole('tabpanel')).toHaveCSS(
		'forced-color-adjust',
		'auto',
	);
	expect(
		(await measurements(host.locator('p:visible'))).text,
	).toBeGreaterThanOrEqual(4.5);
	await tabs.first().focus();
	await page.keyboard.press('ArrowRight');
	await expect(tabs.nth(1)).toBeFocused();
	await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
	await expect(tabs.first()).toHaveCSS('text-decoration-line', 'underline');
	await expect(tabs.nth(1)).toHaveCSS('text-decoration-line', 'none');
	await expect(tabs.nth(1)).toHaveCSS('outline-style', 'auto');
	await expect(tabs.first()).toHaveCSS('forced-color-adjust', 'auto');
	await page.keyboard.press('Space');
	await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
	await expect(tabs.nth(1)).toHaveCSS('text-decoration-line', 'underline');
	await expect(host.getByRole('tabpanel')).toHaveCSS(
		'background-color',
		background,
	);
});

test('measurements cross shadow/slot boundaries and ignore unpainted borders', async ({
	page,
}) => {
	await fixture(page);
	const target = page.locator('tabbed-interface').getByRole('tab').first();
	await target.evaluate((element) => {
		element.style.cssText = 'background:white;color:black;border:none';
	});
	expect(await measurements(target)).toEqual({ text: 21, boundary: 1 });
	for (const border of [
		'2px hidden black',
		'0px solid black',
		'2px solid transparent',
	]) {
		await target.evaluate((element, value) => {
			element.style.border = value;
		}, border);
		expect((await measurements(target)).boundary).toBe(1);
	}
	await target.evaluate((element) => {
		element.style.border = '2px solid black';
	});
	expect((await measurements(target)).boundary).toBe(21);
});

for (const scheme of ['light', 'dark']) {
	test(`${scheme}: default tab contrast`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: scheme });
		await fixture(page);
		const probe = await page.addStyleTag({
			content: 'body { background:Canvas; color:CanvasText; }',
		});
		expect(
			(await measurements(page.getByRole('tab').nth(1))).text,
		).toBeGreaterThanOrEqual(4.5);
		await probe.evaluate((element) => element.remove());
	});

	for (const example of ['live', 'copyable']) {
		test(`${scheme}: ${example} selected pills retain their pair on hover and focus`, async ({
			page,
		}) => {
			await page.emulateMedia({ colorScheme: scheme });
			await page.setViewportSize({ width: 1400, height: 900 });
			await page.goto('/demo/index.html');
			const host = page.locator('tabbed-interface.pills');
			await expect(host).toHaveAttribute('data-layout', 'tabs');
			if (example === 'copyable') {
				const css = await page
					.locator('pre code')
					.filter({
						hasText: 'tabbed-interface.pills::part(tablist)',
					})
					.textContent();
				await page
					.locator('link[href="./styles.css"]')
					.evaluate((link) => link.remove());
				await page.addStyleTag({ content: css });
			}
			await page.mouse.move(0, 0);
			const selected = host.getByRole('tab', { selected: true });
			const pair = await selected.evaluate((tab) => ({
				color: getComputedStyle(tab).color,
				background: getComputedStyle(tab).backgroundColor,
			}));
			const unselected = host
				.getByRole('tab', { selected: false })
				.first();
			await expect(unselected).not.toHaveCSS(
				'background-color',
				pair.background,
			);
			await selected.focus();
			await expect(selected).toHaveCSS('color', pair.color);
			await expect(selected).toHaveCSS(
				'background-color',
				pair.background,
			);
			await selected.hover();
			await expect(selected).toHaveCSS('color', pair.color);
			await expect(selected).toHaveCSS(
				'background-color',
				pair.background,
			);
			await page.keyboard.press('ArrowRight');
			await page.keyboard.press('Space');
			await expect(selected).toBeFocused();
			await selected.hover();
			await expect(selected).toHaveCSS('color', pair.color);
			await expect(selected).toHaveCSS(
				'background-color',
				pair.background,
			);
		});
	}

	test(`${scheme}: demo variants, controls and status surfaces keep readable pairs`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: scheme });
		await page.setViewportSize({ width: 1400, height: 900 });
		await page.goto('/demo/index.html');
		await expect(page.locator('tabbed-interface.pills')).toHaveAttribute(
			'data-layout',
			'tabs',
		);
		for (const selector of [
			'.controls button',
			'.status',
			'.output',
			'.demo-section > p',
			'footer',
			'.api-reference',
		]) {
			for (const element of await page.locator(selector).all()) {
				expect(
					(await measurements(element)).text,
					selector,
				).toBeGreaterThanOrEqual(4.5);
			}
		}
		for (const variant of ['.pills', '.minimal']) {
			const host = page.locator(`tabbed-interface${variant}`);
			for (const tab of await host.getByRole('tab').all()) {
				expect(
					(await measurements(tab)).text,
					variant,
				).toBeGreaterThanOrEqual(4.5);
				await tab.hover();
				expect(
					(await measurements(tab)).text,
					`${variant}: hover`,
				).toBeGreaterThanOrEqual(4.5);
			}
			await expect(host.getByRole('tab', { selected: true })).toHaveCSS(
				'text-decoration-line',
				'none',
			);
			expect(
				(await measurements(host.getByRole('tabpanel'))).text,
			).toBeGreaterThanOrEqual(4.5);
		}
	});
}

for (const demo of ['index.html', 'esm.html', 'unpkg.html']) {
	test(`${demo}: code/live examples reflow without horizontal page overflow`, async ({
		page,
	}) => {
		await page.route(
			/https:\/\/(?:esm\.sh|unpkg\.com)\//,
			async (route) => {
				// Validate this branch's registration contracts, not third-party availability.
				const definition = new URL(
					route.request().url(),
				).pathname.endsWith('/define.js');
				await route.fulfill({
					contentType: 'text/javascript',
					headers: { 'Access-Control-Allow-Origin': '*' },
					body: definition
						? definitionSource.replaceAll(
								"'./tabbed-interface.js'",
								"'/tabbed-interface.js'",
							)
						: source,
				});
			},
		);
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`/demo/${demo}`);
		await expect(page.locator('tabbed-interface').first()).toHaveAttribute(
			'data-layout',
			/tabs|linear/,
		);
		for (const width of [1400, 320]) {
			await page.setViewportSize({ width, height: 900 });
			await expect
				.poll(() =>
					page.evaluate(
						() =>
							document.documentElement.scrollWidth <= innerWidth,
					),
				)
				.toBe(true);
			const pairs = page.locator('.code-demo-pair');
			expect(await pairs.count()).toBeGreaterThan(0);
			for (const pair of await pairs.all()) {
				const code = await pair
					.locator(':scope > micro-lighter')
					.boundingBox();
				const live = await pair.locator(':scope > .demo').boundingBox();
				expect(code).not.toBeNull();
				expect(live).not.toBeNull();
				const fullWidthFitExample = await pair.evaluate((element) =>
					element.classList.contains('responsive-demo-pair'),
				);
				if (width === 1400 && !fullWidthFitExample) {
					expect(code.x + code.width).toBeLessThanOrEqual(live.x);
					expect(Math.abs(code.y - live.y)).toBeLessThan(2);
				} else expect(code.y + code.height).toBeLessThanOrEqual(live.y);
			}
		}
		expect(errors).toEqual([]);
	});

	for (const mode of ['no JavaScript', 'module failure']) {
		test(`${demo}: ${mode} retains readable headings and content`, async ({
			browser,
		}) => {
			const context = await browser.newContext({
				javaScriptEnabled: mode !== 'no JavaScript',
				colorScheme: 'dark',
				viewport: { width: 320, height: 900 },
			});
			await context.route(
				'https://cdn.jsdelivr.net/npm/microlighter@2.2.0/dist/**',
				(route) => route.abort(),
			);
			try {
				const page = await context.newPage();
				if (mode === 'module failure')
					await page.route(
						/(?:\/define\.js|https:\/\/(?:esm\.sh|unpkg\.com)\/)/,
						(route) => route.abort(),
					);
				await page.goto(`/demo/${demo}`);
				if (mode === 'module failure')
					await expect(
						page.locator('#microlighter-status'),
					).toContainText('MicroLighter could not load.');
				for (const host of await page
					.locator('tabbed-interface')
					.all()) {
					for (const heading of await host
						.locator(':scope > h2, :scope > h3')
						.all()) {
						await expect(heading).toBeVisible();
						expect(
							(await measurements(heading)).text,
						).toBeGreaterThanOrEqual(4.5);
					}
				}
				await expect(page.getByRole('tab')).toHaveCount(0);
				expect(
					await page.evaluate(
						() =>
							document.documentElement.scrollWidth <= innerWidth,
					),
				).toBe(true);
			} finally {
				await context.close();
			}
		});
	}
}
