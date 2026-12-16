import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';

const disposers = [];
afterEach(() => {
	for (const dispose of disposers.splice(0)) dispose();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

async function fixture(id) {
	const root = document.createElement('div');
	root.innerHTML = await readFile(`examples/${id}/example.html`, 'utf8');
	document.body.append(root);
	const modules = import.meta.glob('../examples/*/behavior.js');
	expect(modules[`../examples/${id}/behavior.js`]).toBeTypeOf('function');
	const { mount } = await modules[`../examples/${id}/behavior.js`]();
	return { root, mount };
}

it('keeps event feedback within its own example and removes the listener on disposal', async () => {
	const first = await fixture('selection-events');
	const second = await fixture('selection-events');
	const dispose = first.mount(first.root);
	disposers.push(dispose, second.mount(second.root));
	const tabs = first.root.querySelector('#event-demo');
	const send = (tabIndex) =>
		tabs.dispatchEvent(
			new CustomEvent('tabbed-interface:change', {
				detail: {
					tabIndex,
					tabId: 'selected-tab',
					tabpanelId: 'selected-panel',
				},
			}),
		);
	send(2);
	expect(first.root.querySelector('#event-output').textContent).toContain(
		'index=2',
	);
	expect(second.root.querySelector('#event-output').textContent).toContain(
		'Waiting',
	);
	dispose();
	send(1);
	expect(first.root.querySelector('#event-output').textContent).toContain(
		'index=2',
	);
});

it('mounts external methods once per root and restores hidden controls on disposal', async () => {
	vi.spyOn(customElements, 'get').mockReturnValue(HTMLElement);
	const { root, mount } = await fixture('select-with-methods');
	const tabs = root.querySelector('#programmatic-demo');
	tabs.next = vi.fn();
	const controls = root.querySelector('#selection-controls');
	const next = controls.querySelector('[data-action="next"]');
	const dispose = mount(root);
	expect(controls.hidden).toBe(false);
	next.click();
	expect(tabs.next).toHaveBeenCalledTimes(1);
	tabs.dispatchEvent(
		new CustomEvent('tabbed-interface:change', { detail: { tabIndex: 2 } }),
	);
	expect(root.querySelector('#programmatic-output').textContent).toContain(
		'Current tab: 2',
	);
	dispose();
	expect(controls.hidden).toBe(true);
	next.click();
	expect(tabs.next).toHaveBeenCalledTimes(1);
	disposers.push(mount(root));
	next.click();
	expect(tabs.next).toHaveBeenCalledTimes(2);
});

it('changes presentation without replacing entered content and stops after disposal', async () => {
	vi.spyOn(customElements, 'get').mockReturnValue(HTMLElement);
	const { root, mount } = await fixture('presentation-control');
	const input = root.querySelector('input');
	input.value = 'Leave at reception';
	const dispose = mount(root);
	const mode = root.querySelector('#presentation-mode');
	const example = root.querySelector('#presentation-example');
	mode.value = 'linear';
	mode.dispatchEvent(new Event('change'));
	expect(example.presentation).toBe('linear');
	expect(root.querySelector('input')).toBe(input);
	expect(input.value).toBe('Leave at reception');
	dispose();
	expect(root.querySelector('#presentation-controls').hidden).toBe(true);
	mode.value = 'tabs';
	mode.dispatchEvent(new Event('change'));
	expect(example.presentation).toBe('linear');
});

it('initializes method feedback from the current selection on mount and remount', async () => {
	const { root, mount } = await fixture('select-with-methods');
	const tabs = root.querySelector('#programmatic-demo');
	const output = root.querySelector('#programmatic-output');
	await vi.waitFor(() => {
		tabs.activeIndex = 2;
		expect(tabs.activeIndex).toBe(2);
	});
	const dispose = mount(root);
	disposers.push(dispose);
	expect(output.textContent).toContain('Current tab: 2');
	dispose();
	tabs.activeIndex = 1;
	disposers.push(mount(root));
	expect(output.textContent).toContain('Current tab: 1');
});

it.each([
	['select-with-methods', '#selection-controls'],
	['presentation-control', '#presentation-controls'],
])('supports mount(document) in the copied %s sample', async (id, selector) => {
	vi.spyOn(customElements, 'get').mockReturnValue(HTMLElement);
	const { root, mount } = await fixture(id);
	disposers.push(mount(document));
	expect(root.querySelector(selector).hidden).toBe(false);
});

it('does not reveal or wire controls when definition completes after disposal', async () => {
	vi.spyOn(customElements, 'get').mockReturnValue(undefined);
	let define;
	vi.spyOn(customElements, 'whenDefined').mockReturnValue(
		new Promise((resolve) => {
			define = resolve;
		}),
	);
	const { root, mount } = await fixture('select-with-methods');
	const tabs = root.querySelector('#programmatic-demo');
	tabs.next = vi.fn();
	mount(root)();
	define(HTMLElement);
	await Promise.resolve();
	expect(root.querySelector('#selection-controls').hidden).toBe(true);
	root.querySelector('[data-action="next"]').click();
	expect(tabs.next).not.toHaveBeenCalled();
});
