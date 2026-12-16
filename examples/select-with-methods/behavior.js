export function mount(root) {
	const registry = (root.ownerDocument ?? root).defaultView.customElements;
	let current = root;
	let cleanup;
	const initialize = () => {
		if (!current) return;
		const programmaticTabs = current.querySelector('#programmatic-demo');
		const output = current.querySelector('#programmatic-output');
		const controls = current.querySelector('#selection-controls');
		const wasHidden = controls.hidden;
		const methods = {
			first: () => programmaticTabs.first(),
			previous: () => programmaticTabs.previous(),
			next: () => programmaticTabs.next(),
			last: () => programmaticTabs.last(),
		};
		const buttons = [...controls.querySelectorAll('button')];
		const update = (event) => {
			output.textContent = output.dataset.message.replace(
				'{tabIndex}',
				event.detail.tabIndex,
			);
		};
		programmaticTabs.addEventListener('tabbed-interface:change', update);
		for (const button of buttons)
			button.addEventListener('click', methods[button.dataset.action]);
		controls.hidden = false;
		cleanup = () => {
			programmaticTabs.removeEventListener(
				'tabbed-interface:change',
				update,
			);
			for (const button of buttons)
				button.removeEventListener(
					'click',
					methods[button.dataset.action],
				);
			controls.hidden = wasHidden;
		};
	};
	if (registry.get('tabbed-interface')) initialize();
	else registry.whenDefined('tabbed-interface').then(initialize);
	return () => {
		current = null;
		cleanup?.();
		cleanup = undefined;
	};
}
