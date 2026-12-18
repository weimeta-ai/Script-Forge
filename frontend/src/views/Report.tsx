// 报告页：封面、评分、章节导航与 PDF 下载
// -----------------------------------------------------------------------------
// 路由：/report/:id  （id 是 scriptId）
// 数据：useReport(id) → GET /scripts/:id/report
// 渲染：marked + DOMPurify + addAnchors（在 MarkdownReport 内）
// TOC：本页面实现（h1-h3 抽取 + 滚动联动 + activeId 高亮）
// =============================================================================

import './workspace.css';
import DOMPurify from 'dompurify';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useActiveTask, useReport } from '../api/scripts';
import { CoverGenerator } from '../components/CoverGenerator';
import { PipelineStatusBar } from '../components/PipelineStatusBar';
import { PageBackground } from '../components/shell';
import { configureMarked, marked } from '../lib/marked-config';
import {
	addAnchors,
	gradeColor,
	normalizeReportMarkdown,
	stripDisclaimerHtml,
	type TocItem,
} from '../lib/report-md';
import { useAuthStore } from '../store/auth';
import { toast } from '../store/toast';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export default function ReportPage() {
	const { id } = useParams<{ id: string }>();
	const { data, isLoading, error } = useReport(id);
	// 封面任务状态（弹框关闭后任务仍在后台跑，卡片上持续可见"生成中"）
	const { data: activeTaskData } = useActiveTask(id);

	const [activeId, setActiveId] = useState<string>('');
	const [coverOpen, setCoverOpen] = useState(false);
	const [pdfLoading, setPdfLoading] = useState(false);

	// 渲染 markdown → sanitize → 注入 anchor + 抽取 TOC（单次计算）
	const { cleanHtml, toc } = useMemo(() => {
		if (!data?.report?.trim()) return { cleanHtml: '', toc: [] };
		configureMarked();
		const normalized = normalizeReportMarkdown(data.report);
		const rendered = marked.parse(normalized, { async: false }) as string;
		const noDisclaimer = stripDisclaimerHtml(rendered);
		const sanitized = DOMPurify.sanitize(noDisclaimer, {
			ADD_ATTR: ['target', 'id'],
		});
		const { html, toc } = addAnchors(sanitized);
		return { cleanHtml: html, toc };
	}, [data?.report]);

	// 初始化 activeId
	useEffect(() => {
		if (toc.length > 0) setActiveId(toc[0].id);
	}, [toc]);

	// 滚动联动 - 基于 scrollY 找当前最近标题
	useEffect(() => {
		if (!toc.length) return;
		let raf = 0;
		function update() {
			raf = 0;
			const sections = toc
				.map((item) => document.getElementById(item.id))
				.filter((el): el is HTMLElement => !!el);
			if (!sections.length) return;
			const offset = 140;
			const scrollY = window.scrollY + offset;
			let currentId = sections[0].id;
			for (const s of sections) {
				if (s.offsetTop <= scrollY) {
					currentId = s.id;
				} else {
					break;
				}
			}
			setActiveId(currentId);
		}
		function onScroll() {
			if (raf) return;
			raf = window.requestAnimationFrame(update);
		}
		update();
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onScroll);
		return () => {
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onScroll);
			if (raf) cancelAnimationFrame(raf);
		};
	}, [toc]);

	async function handleDownloadPdf() {
		if (!id || pdfLoading) return;
		setPdfLoading(true);
		toast.info('正在生成 PDF，请稍候…');
		try {
			const token = useAuthStore.getState().token;
			const res = await fetch(
				`${API_BASE_URL}/scripts/${id}/report/pdf`,
				{
					headers: token ? { Authorization: `Bearer ${token}` } : {},
				},
			);
			if (!res.ok) {
				throw new Error(`导出失败: ${res.status}`);
			}
			const blob = await res.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = `${displayTitle || 'report'}.pdf`;
			a.click();
			URL.revokeObjectURL(url);
			toast.success('已导出 PDF');
		} catch (e) {
			console.error('[Report] PDF export failed:', e);
			toast.error(e, '导出 PDF 失败');
		} finally {
			setPdfLoading(false);
		}
	}

	if (isLoading) {
		return (
			<div
				className="p-10 text-center font-sans"
				style={{ color: 'var(--color-text-muted)' }}
			>
				正在加载报告…
			</div>
		);
	}

	if (error || !data) {
		return (
			<div
				className="p-10 text-center font-sans"
				style={{ color: 'var(--color-primary)' }}
			>
				{error instanceof Error ? error.message : '报告加载失败'}
				<div className="mt-4">
					<Link
						to="/history"
						className="font-sans text-sm underline"
						style={{ color: 'var(--color-primary-hover)' }}
					>
						返回历史列表
					</Link>
				</div>
			</div>
		);
	}

	const { script, version } = data;
	const scoreDetails = version.scoreDetails ?? null;
	const dateText = new Date(script.createdAt).toLocaleString('zh-CN', {
		hour12: false,
	});
	const durationSec = scoreDetails?.durationMs
		? (scoreDetails.durationMs / 1000).toFixed(1)
		: '—';
	const displayTitle = script.title || '未命名剧本';
	const fileName = script.fileName ?? `${script.title}.txt`;
	const score = scoreDetails?.score;
	const grade = scoreDetails?.grade;
	const hasScore = typeof score === 'number' && score > 0;
	const color = gradeColor(grade);

	// 封面三态：已选定 coverUrl > 候选待选定（coverUrlCandidates 非空）> 完全未生成
	// 叠加"生成中"态：coverTask running/pending 时卡片显示进度徽章，完成后自动切换待选定
	const coverCandidates = script.coverUrlCandidates ?? [];
	const hasCover = Boolean(script.coverUrl);
	const hasPendingCandidates = !hasCover && coverCandidates.length > 0;
	const coverTaskStatus = activeTaskData?.coverTask?.status;
	const isCoverGenerating =
		coverTaskStatus === 'running' || coverTaskStatus === 'pending';
	// 报告页预览图：已选定用选定值，否则用第一张候选（让用户立刻看到生成结果）
	const previewCoverUrl = script.coverUrl ?? coverCandidates[0];

	function handleTocClick(e: React.MouseEvent, item: TocItem) {
		e.preventDefault();
		const el = document.getElementById(item.id);
		if (el) {
			el.scrollIntoView({ behavior: 'smooth', block: 'start' });
			setActiveId(item.id);
		}
	}

	return (
		<div
			style={{
				padding: '0 0 32px',
				position: 'relative',
				zIndex: 1,
			}}
		>
			<PageBackground decorLevel="L2" />
			<div
				className="review-page mx-auto w-full max-w-[1480px]"
				style={{
					display: 'flex',
					flexDirection: 'column',
					gap: '20px',
					position: 'relative',
					zIndex: 1,
				}}
			>
				{/* ========== 流程状态引导条（sticky 顶部）========== */}
				<PipelineStatusBar
					variant="full"
					scriptId={id!}
					onExportClick={handleDownloadPdf}
					onCoverClick={() => setCoverOpen((v) => !v)}
					coverOpen={coverOpen}
					exportLoading={pdfLoading}
				/>

				{/* ========== 封面生成区块（点击 Hero「生成封面」按钮展开）========== */}
				<CoverGenerator
					scriptId={id!}
					title={displayTitle}
					initialCoverUrl={script.coverUrl}
					initialCandidates={script.coverUrlCandidates}
					open={coverOpen}
					onClose={() => setCoverOpen(false)}
				/>

				<section className="review-hero">
					<button type="button" className="review-cover" onClick={() => setCoverOpen(true)}
						aria-label={isCoverGenerating ? '封面生成中' : hasCover ? '更换封面' : hasPendingCandidates ? '查看候选封面' : '生成封面'}>
						{previewCoverUrl ? (
							<img src={previewCoverUrl} alt={displayTitle} onError={({ currentTarget: img }) => {
								if (!img.src.endsWith('/drama-cover-default.svg')) img.src = '/drama-cover-default.svg';
							}} />
						) : (
							<div className="review-jacket">
								<span>WEISCRIPT</span>
								<strong>{displayTitle}</strong>
							</div>
						)}
						<span>{isCoverGenerating ? '封面生成中…' : hasPendingCandidates ? `选择封面 · ${coverCandidates.length}` : hasCover ? '更换封面' : '＋ 生成封面'}</span>
					</button>
					<div className="review-identity">
						<div className="ws-kicker">剧本评估报告</div>
						<h1>{displayTitle}</h1>
						<p>{fileName}</p>
						<div className="review-facts">
							<span>评估时间<b>{dateText}</b></span>
							<span>分析耗时<b>{durationSec}{durationSec !== '—' && ' s'}</b></span>
						</div>
					</div>
					{hasScore && (
						<div className="review-rating">
							<div className="review-dial" style={{ background: `conic-gradient(${color} ${Math.min(100, score)}%, var(--color-border) 0)` }}>
								<div><strong>{score}</strong><span>综合评分</span></div>
							</div>
							{grade && <div>商业潜力 <b style={{ color }}>{grade}</b></div>}
						</div>
					)}
				</section>

				{/* ========== 主体（报告 + 右侧 TOC）========== */}
				<div
					className="review-columns"
				>
					<section className="ws-sheet review-paper">
						<article
							className="report-body"
							dangerouslySetInnerHTML={{ __html: cleanHtml }}
						/>

						<div
							className="mt-16 rounded-[16px] px-5 py-4 text-center"
							style={{
								border: '1px solid rgba(96,75,255,0.14)',
								background: 'rgba(96,75,255,0.04)',
							}}
						>
							<p
								className="font-serif italic"
								style={{ color: 'var(--color-primary)', fontSize: '15px' }}
							>
								本报告由 AI 生成，仅供创作参考。结论可能存在偏差，请结合专业判断使用。
							</p>
						</div>
					</section>

					{/* 右侧 TOC + 分析信息 */}
					<aside
						className="grid gap-4 self-start"
						style={{
							position: 'sticky',
							top: '90px',
							alignContent: 'start',
						}}
					>
						<div className="ws-sheet" style={{ padding: '24px' }}>

							<div
								className="text-lg font-semibold"
								style={{ color: 'var(--color-text)' }}
							>
								报告导航
							</div>
							<nav className="mt-4 flex flex-col">
								{toc.length === 0 ? (
									<div
										className="font-sans text-xs"
										style={{ color: 'var(--color-text-subtle)' }}
									>
										报告无可用标题
									</div>
								) : (
									toc.map((item, index) => (
										<a
											key={item.id}
											href={`#${item.id}`}
											onClick={(e) => handleTocClick(e, item)}
											style={{
												display: 'flex',
												alignItems: 'baseline',
												gap: 8,
												padding: '8px 2px',
												color:
													activeId === item.id
														? 'var(--color-primary)'
														: 'var(--color-text-muted)',
												fontSize: '13px',
												lineHeight: 1.6,
											}}
										>
											<span
												style={{
													flex: '0 0 auto',
													minWidth: 20,
													textAlign: 'right',
													color:
														activeId === item.id
															? 'var(--color-primary)'
															: 'var(--color-text-subtle)',
													fontVariantNumeric:
														'tabular-nums',
												}}
											>
												{index + 1}.
											</span>
											<span style={{ flex: 1 }}>
												{item.text}
											</span>
										</a>
									))
								)}
							</nav>
						</div>

						<div className="ws-sheet" style={{ padding: '24px' }}>

							<div
								className="text-lg font-semibold"
								style={{ color: 'var(--color-text)' }}
							>
								分析信息
							</div>
							<div className="mt-5 grid gap-3">
								<MetaCard label="脚本文件" value={fileName} />
								<MetaCard label="报告 ID" value={version.id} />
								<MetaCard
									label="结果等级"
									value={grade ?? '未评级'}
								/>
							</div>
						</div>
					</aside>
				</div>
			</div>
		</div>
	);
}

function MetaCard({ label, value }: { label: string; value: string }) {
	return (
		<div
			style={{
				padding: '14px 16px',
				borderRadius: '14px',
				background: 'var(--color-surface)',
				border: '1px solid rgb(var(--line-rgb) / 0.08)',
			}}
		>
			<div
				className="font-sans text-[11px]"
				style={{ color: 'var(--color-text-subtle)', marginBottom: '8px' }}
			>
				{label}
			</div>
			<div
				className="font-sans text-sm"
				style={{
					color: 'var(--color-text)',
					lineHeight: 1.6,
					wordBreak: 'break-word',
				}}
			>
				{value}
			</div>
		</div>
	);
}
