// 登录/注册页共享外层壳（双栏 grid + 共享左栏 + children 右栏）
// -----------------------------------------------------------------------------
// 职责（SOLID-S）：仅负责页面级布局容器
//   - 随主题切换背景
//   - 自适应 双栏 grid 容器（左大右小）
//   - 自动渲染共享左栏（AuthLeftPanel）
//   - children 为右栏表单卡（AuthFormCard）
// =============================================================================

import type { ReactNode } from 'react';

import { ThemeSwitch } from '../Appearance';
import { AuthLeftPanel } from './AuthLeftPanel';

interface AuthLayoutProps {
	children: ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
	return (
		<div
			className="auth-surface px-2 py-2 md:px-4 md:py-4"
			style={{
				position: 'relative',
				minHeight: '100vh',
			}}
		>
			<ThemeSwitch />
			<div
				className="mx-auto grid w-full max-w-[1640px] gap-4 overflow-hidden rounded-[16px] min-h-[calc(100vh-32px)] md:min-h-[calc(100vh-48px)] md:grid-cols-[minmax(0,_1.2fr)_minmax(400px,39%)] lg:gap-8 xl:gap-14"
				style={{
					position: 'relative',
					zIndex: 1,
				}}
			>
				<AuthLeftPanel />
				{children}
			</div>
		</div>
	);
}
