import { execFileSync } from 'node:child_process';
import {
	cpSync,
	copyFileSync,
	mkdtempSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import { buildExamples } from '../scripts/build-examples.js';

it('preserves release hooks and stages every rebuilt output, including prerelease CDN pins', async () => {
	const source = join(dirname(fileURLToPath(import.meta.url)), '..');
	const root = mkdtempSync(join(tmpdir(), 'tabbed-interface-version-'));
	try {
		mkdirSync(join(root, 'scripts'));
		for (const file of [
			'examples',
			'demo',
			'README.md',
			'LICENSE',
			'index.js',
			'define.js',
			'tabbed-interface.js',
			'custom-elements.json',
		])
			cpSync(join(source, file), join(root, file), { recursive: true });
		const packageJSON = JSON.parse(
			readFileSync(join(source, 'package.json'), 'utf8'),
		);
		expect(packageJSON.scripts.version).toBe(
			'node scripts/update-demo-versions.js && npm run examples:build -- --stage && git add examples/esm/registration.html',
		);
		expect(packageJSON.scripts.postversion).toBe('git push --follow-tags');
		packageJSON.version = '9.8.7-beta.1+test';
		writeFileSync(join(root, 'package.json'), JSON.stringify(packageJSON));
		copyFileSync(
			join(source, 'scripts/update-demo-versions.js'),
			join(root, 'scripts/update-demo-versions.js'),
		);
		execFileSync('git', ['init', '--quiet'], { cwd: root });
		execFileSync(process.execPath, ['scripts/update-demo-versions.js'], {
			cwd: root,
		});
		expect(
			readFileSync(join(root, 'examples/esm/registration.html'), 'utf8'),
		).toContain('@9.8.7-beta.1+test/');
		let outputs = await buildExamples({ cwd: root, stage: true });
		expect(
			outputs
				.get('demo/esm.html')
				.match(/tabbed-interface@9\.8\.7-beta\.1\+test\//g),
		).toHaveLength(2);
		packageJSON.version = '9.8.7';
		writeFileSync(join(root, 'package.json'), JSON.stringify(packageJSON));
		execFileSync(process.execPath, ['scripts/update-demo-versions.js'], {
			cwd: root,
		});
		expect(
			readFileSync(join(root, 'examples/esm/registration.html'), 'utf8'),
		).toContain('@9.8.7/');
		outputs = await buildExamples({ cwd: root, stage: true });
		for (const [file, contents] of outputs) {
			expect(
				execFileSync('git', ['show', `:${file}`], {
					cwd: root,
					encoding: 'utf8',
				}),
			).toBe(contents);
		}
		const demo = outputs.get('demo/esm.html');
		expect(demo.match(/tabbed-interface@9\.8\.7\//g)).toHaveLength(2);
		expect(demo).not.toContain('beta');
		expect(
			JSON.parse(outputs.get('examples/catalog.json')).component.version,
		).toBe('9.8.7');
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
