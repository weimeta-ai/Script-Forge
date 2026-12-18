import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'system';

const system = window.matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
const key = 'weiscript-theme';

function preference(value?: string | null): Theme {
	return value === 'dark' || value === 'light' ? value : 'system';
}

function applyTheme(theme: Theme) {
	root.dataset.theme = theme;
	const dark = theme === 'dark' || (theme === 'system' && system.matches);
	if (dark === root.classList.contains('dark')) return;
	root.classList.add('theme-changing');
	root.classList.toggle('dark', dark);
	// Commit the new palette in a single paint, then restore hover transitions.
	requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-changing')));
}

interface AppState {
	count: number;
	increment: () => void;
	theme: Theme;
	setTheme: (theme: Theme) => void;
}

export const useAppStore = create<AppState>((set) => ({
	count: 0,
	increment: () => set((state) => ({ count: state.count + 1 })),
	theme: preference(root.dataset.theme),
	setTheme: (theme) => {
		set({ theme });
		try {
			localStorage.setItem(key, theme);
		} catch {
			// Storage may be disabled. Keep the selection for this page.
		}
	},
}));

const sync = () => applyTheme(useAppStore.getState().theme);
const unsubscribe = useAppStore.subscribe(sync);
function onStorage(event: StorageEvent) {
	if (event.key === key || event.key === null) {
		useAppStore.setState({ theme: preference(event.newValue) });
	}
}
sync();
system.addEventListener('change', sync);
window.addEventListener('storage', onStorage);
if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		unsubscribe();
		system.removeEventListener('change', sync);
		window.removeEventListener('storage', onStorage);
	});
}
