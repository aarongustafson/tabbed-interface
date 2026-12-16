export function mount(root) {
	const eventTabs = root.querySelector('#event-demo');
	const eventOutput = root.querySelector('#event-output');
	const update = (event) => {
		eventOutput.textContent = eventOutput.dataset.message.replace(
			/\{(tabIndex|tabId|tabpanelId)\}/g,
			(_, key) => event.detail[key],
		);
	};
	eventTabs.addEventListener('tabbed-interface:change', update);
	return () =>
		eventTabs.removeEventListener('tabbed-interface:change', update);
}
