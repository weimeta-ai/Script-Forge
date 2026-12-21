import { Monitor, Moon, Sun } from 'lucide-react';
import { useAppStore } from '../store';
import './appearance.css';

const choices = [
	{ value: 'light', name: '浅色', Icon: Sun },
	{ value: 'dark', name: '深色', Icon: Moon },
	{ value: 'system', name: '跟随系统', Icon: Monitor },
] as const;

export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
	const theme = useAppStore((state) => state.theme);
	const setTheme = useAppStore((state) => state.setTheme);
	if (compact) {
		const index = choices.findIndex((item) => item.value === theme);
		const { Icon, name } = choices[index];
		const next = choices[(index + 1) % choices.length];
		const label = `当前${name}，切换至${next.name}`;
		return <button type="button" className="theme-cycle" title={label} aria-label={label}
			onClick={() => setTheme(next.value)}><Icon size={16} /></button>;
	}
	return (
		<div role="group" aria-label="外观模式" className="theme-switch">
			{choices.map(({ value, name, Icon }) => (
				<button type="button" key={value} title={name} aria-label={name}
					aria-pressed={theme === value} onClick={() => setTheme(value)}>
					<Icon size={15} strokeWidth={1.8} />
					<span>{value === 'system' ? '系统' : name}</span>
				</button>
			))}
		</div>
	);
}

export function BrandMark({ width, compact = false }: { width: number; compact?: boolean }) {
	return (
		<span className={compact ? 'brand-frame brand-symbol' : 'brand-frame'}
			style={{ width }} role="img" aria-label="WeiTV" title="WeiTV 唯元剧创智能体">
			{compact ? <img src="/favicon.svg" alt="" /> : <>
				<img className="brand-light" src="/weitv-wordmark-dark.svg" alt="" />
				<img className="brand-dark" src="/weitv-wordmark-ink.svg" alt="" />
			</>}
		</span>
	);
}
