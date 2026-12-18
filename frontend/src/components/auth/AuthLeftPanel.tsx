// 登录/注册页共享左栏（轮播主视觉）
// -----------------------------------------------------------------------------
// 职责（SOLID-S）：仅负责左栏视觉呈现
//   - 拉取后台上传的启用轮播（useActiveBanners）
//   - 三态渲染：有数据 → LoginCarousel；加载中 → Loader2；空 → 静态 loginBg 兜底
// =============================================================================

import { Loader2 } from 'lucide-react';
import { useActiveBanners } from '../../api/login-banner';
import loginBg from '../../assets/night-letter.jpg';
import { LoginCarousel } from '../LoginCarousel';

export function AuthLeftPanel() {
	const { data: banners, isLoading: bannersLoading } = useActiveBanners();

	return (
		<section
			className="panel-paper hidden md:block lg:min-h-[calc(100vh-48px)]"
			style={{
				margin: '10px',
				padding: 0,
				overflow: 'hidden',
				position: 'relative',
			}}
		>
			{/* 装饰背景层 */}
			<div
				style={{
					position: 'absolute',
					inset: 0,
					pointerEvents: 'none',
				}}
			/>

			<div className="relative z-10 flex h-full flex-col">
				{/* 主视觉：轮播图（后台上传 → OSS → 登录页展示；空时回退到静态图） */}
				<div
					className="relative flex-1 overflow-hidden"
					style={{
						minHeight: '280px',
						borderRadius: '16px',
						border: '1px solid rgba(84,84,97,0.12)',
						boxShadow: '0 12px 32px -14px rgba(16,16,21,0.22)',
					}}
				>
					{banners && banners.length > 0 ? (
						<LoginCarousel banners={banners} />
					) : bannersLoading ? (
						<div
							className="absolute inset-0 flex items-center justify-center"
							style={{ background: 'rgba(16,16,21,0.04)' }}
						>
							<Loader2
								size={28}
								className="animate-spin"
								style={{ color: 'var(--color-text-subtle)' }}
							/>
						</div>
					) : (
						<>
							<img
								src={loginBg}
								alt="《末班来信》：雨夜车厢内的女子在读信"
								className="absolute inset-0 h-full w-full object-cover"
								style={{ objectPosition: '77% center' }}
							/>
							{/* 底部渐变压暗：增强胶片感 */}
							<div
								className="absolute inset-0"
								style={{
									background:
										'linear-gradient(180deg, transparent 40%, rgba(8,7,23,0.88) 100%)',
									pointerEvents: 'none',
								}}
							/>
							<div className="absolute bottom-[8%] left-[7%] text-white">
								<div className="mb-5 text-xs tracking-[0.22em] text-white/80">WEISCRIPT　/　剧本选读　01</div>
								<div style={{fontFamily:'Songti SC, STSong, serif',fontSize:'clamp(32px,4vw,64px)',fontWeight:600,letterSpacing:'.08em'}}>末班来信</div>
								<p className="mt-3 mr-5 text-base text-white/85">末班车上，她捡到一封来自明天的信。</p>
							</div>
						</>
					)}
				</div>
			</div>
		</section>
	);
}
