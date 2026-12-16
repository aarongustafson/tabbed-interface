export function mount(root) {
	const registry = (root.ownerDocument ?? root).defaultView.customElements;
	let current = root;
	let cleanup;
	const initialize = () => {
		if (!current) return;
		const mode = current.querySelector('#presentation-mode');
		const example = current.querySelector('#presentation-example');
		const controls = current.querySelector('#presentation-controls');
		const wasHidden = controls.hidden;
		const update = () => {
			example.presentation = mode.value;
		};
		mode.addEventListener('change', update);
		controls.hidden = false;
		cleanup = () => {
			mode.removeEventListener('change', update);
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
