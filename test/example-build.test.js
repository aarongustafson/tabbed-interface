import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'prettier';
import { afterEach, expect, it } from 'vitest';

const temporary = [];
afterEach(async () => {
	for (const root of temporary.splice(0))
		await rm(root, { recursive: true, force: true });
});

it('authors each example once while keeping the component’s own code/live pairs static', async () => {
	const catalog = JSON.parse(await readFile('examples/catalog.json', 'utf8'));
	const { buildExamples } = await import('../scripts/build-examples.js');
	const outputs = await buildExamples({ write: false });
	for (const [file, contents] of outputs)
		expect(await readFile(file), file).toEqual(Buffer.from(contents));
	for (const file of [
		'demo/index.html',
		'demo/esm.html',
		'demo/unpkg.html',
	]) {
		const template = document.createElement('template');
		template.innerHTML = outputs.get(file);
		expect(template.content.querySelector('[data-demo-tabs]')).toBeNull();
		expect(
			template.content.querySelector('#demo-tabs-controls'),
		).toBeNull();
		for (const pair of template.content.querySelectorAll(
			'.code-demo-pair',
		)) {
			expect(
				pair.querySelector(':scope > micro-lighter pre code'),
			).not.toBeNull();
			expect(
				pair.querySelector(':scope > .demo tabbed-interface'),
			).not.toBeNull();
		}
	}
	const main = document.createElement('template');
	main.innerHTML = outputs.get('demo/index.html');
	for (const example of catalog.examples.filter(
		(entry) => entry.storybook !== false,
	)) {
		const section = main.content.getElementById(example.id);
		expect(section, example.id).not.toBeNull();
		expect(
			await format(section.querySelector('.demo').innerHTML, {
				parser: 'html',
			}),
		).toBe(await format(example.html, { parser: 'html' }));
	}
	expect(
		main.content.querySelector('#presentation-control .demo script'),
	).toBeNull();
	expect(
		main.content.querySelector(
			'#rendered-fit .demo #responsive-layout-demo',
		),
	).not.toBeNull();
	const presentation = catalog.examples.find(
		({ id }) => id === 'presentation-control',
	);
	expect(
		presentation.sources.some(({ code }) =>
			code.includes('example.presentation = mode.value'),
		),
	).toBe(true);
});

it('stages only public runtime, demos, and behavior files without altering authoring inputs', async () => {
	const { buildPages } = await import('../scripts/build-pages.js');
	const root = await mkdtemp(join(tmpdir(), 'tabbed-pages-'));
	temporary.push(root);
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
		await cp(file, join(root, file), { recursive: true });
	const output = await buildPages({ cwd: root });
	for (const file of [
		'define.js',
		'tabbed-interface.js',
		'examples/presentation-control/behavior.js',
		'demo/example-behaviors.js',
	])
		expect(await readFile(join(output, file))).toEqual(
			await readFile(file),
		);
	for (const file of [
		'package.json',
		'examples/index.json',
		'examples/catalog.json',
		'examples/basic-use/example.html',
		'scripts/build-examples.js',
	])
		await expect(readFile(join(output, file))).rejects.toMatchObject({
			code: 'ENOENT',
		});
});

it('packs the catalog and its behavior closure without shipping authoring inputs or demos', async () => {
	const result = JSON.parse(
		execFileSync(
			'npm',
			['pack', '--dry-run', '--json', '--ignore-scripts'],
			{
				encoding: 'utf8',
			},
		),
	);
	const packages = Array.isArray(result) ? result : Object.values(result);
	expect(packages).toHaveLength(1);
	const [packed] = packages;
	const files = packed.files.map(({ path }) => path);
	const catalog = JSON.parse(await readFile('examples/catalog.json', 'utf8'));
	expect(files).toContain('examples/catalog.json');
	for (const example of catalog.examples.filter(
		(entry) => entry.behaviorPath,
	))
		expect(files).toContain(
			new URL(
				example.behaviorPath,
				'https://package.test/demo/',
			).pathname.slice(1),
		);
	expect(
		files.some(
			(file) =>
				file.startsWith('demo/') ||
				/examples\/.*\.(?:html|css)$/.test(file),
		),
	).toBe(false);
	const pkg = JSON.parse(await readFile('package.json', 'utf8'));
	expect(pkg.exports['./examples/catalog.json']).toBe(
		'./examples/catalog.json',
	);
});
