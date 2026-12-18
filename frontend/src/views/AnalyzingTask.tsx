// 分析进度页：阶段列表、过程记录和报告跳转
// -----------------------------------------------------------------------------
// 路由：/analyzing-task/:taskId?scriptId=xxx
// 数据：useTaskStatus（8 节点分析）
// 状态：
//   - task.status === 'done' → 600ms 后跳转 /report/:scriptId?tab=...
//   - task.status === 'error' → 显示错误，提供返回上传页按钮
// =============================================================================

import './workspace.css'
import { Check, CircleAlert, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
	useActiveTask,
	useRetryAnalysis,
	useStopAnalysis,
	useTaskStatus,
	type TaskEvent
} from '../api/scripts'
import { creditKeys, useMyBalance } from '../api/credit'
import { AnimatedProgress } from '../components/AnimatedProgress'
import { PageBackground } from '../components/shell'
import { fmtCredits } from '../lib/credit-tx-display'
import { ANALYSIS_NODES } from '../lib/nodes'
import { useQueryClient } from '@tanstack/react-query'

type TaskPhase = 'analyze'

interface NodeViewState {
	id: string
	name: string
	en: string
	desc: string
	icon: string
	progress: number
	status: 'pending' | 'running' | 'done' | 'error'
	lastMessage?: string
}

interface TimelineItem {
	key: string
	label: string
	message: string
	time: string
	tone: 'running' | 'done' | 'error' | 'neutral'
}

export default function AnalyzingTaskPage() {
	const navigate = useNavigate()
	const { taskId } = useParams<{ taskId: string }>()
	const [searchParams] = useSearchParams()
	const scriptId = searchParams.get('scriptId') ?? undefined
	const phase = (searchParams.get('phase') as TaskPhase | null) ?? 'analyze'

	// URL 兜底：taskId 缺失但 scriptId 存在时，查剧本最近活跃 task 并 replace URL
	// 场景：用户从 History 卡片"分析中"点击进入，或刷新后 URL 丢失 taskId
	const activeTaskQuery = useActiveTask(
		!taskId && scriptId ? scriptId : undefined
	)
	useEffect(() => {
		if (!taskId && scriptId && activeTaskQuery.data?.analyzeTask?.taskId) {
			navigate(
				`/analyzing-task/${activeTaskQuery.data.analyzeTask.taskId}?scriptId=${scriptId}&phase=${phase}`,
				{ replace: true }
			)
		}
	}, [taskId, scriptId, activeTaskQuery.data, navigate, phase])

	// 8 节点分析状态接口
	const analyzeStatus = useTaskStatus(scriptId, taskId)

	// 重试 mutation（error / canceled 状态下使用）
	const retryMutation = useRetryAnalysis()
	// 停止 mutation（running / pending 状态下使用）
	const stopMutation = useStopAnalysis()

	// 余额：失败退款提示展示「当前余额」用，retry 后失效刷新
	const { data: balanceData } = useMyBalance()
	const balance = balanceData?.balance ?? 0
	const queryClient = useQueryClient()

	async function handleRetry() {
		if (!scriptId || !taskId || retryMutation.isPending) return
		try {
			const result = await retryMutation.mutateAsync({
				scriptId,
				taskId
			})
			// 重新分析会再次扣减 2000 积分，刷新余额
			queryClient.invalidateQueries({ queryKey: creditKeys.balance() })
			// 跳转到新 task 的分析页（同 phase / scriptId）
			navigate(
				`/analyzing-task/${result.taskId}?scriptId=${scriptId}&phase=${phase}`,
				{ replace: true }
			)
		} catch (e) {
			// 重试失败：保持原页面，错误信息由 mutation 渲染
			console.error('[AnalyzingTask] retry failed:', e)
		}
	}

	async function handleStop() {
		if (!scriptId || !taskId || stopMutation.isPending) return
		if (!window.confirm('确定停止当前分析？已完成的进度将不会保存。'))
			return
		try {
			await stopMutation.mutateAsync({ scriptId, taskId })
			// 后端改 status='canceled'，前端轮询自动收到并停轮询
			// 不主动 navigate，让用户在原页看到「已停止」状态
		} catch (e) {
			console.error('[AnalyzingTask] stop failed:', e)
		}
	}

	const data = analyzeStatus.data
	const error = analyzeStatus.error

	const [elapsed, setElapsed] = useState(0)
	const startedRef = useRef<number>(0)
	const stoppedRef = useRef(false)
	const recordListRef = useRef<HTMLDivElement>(null)

	// 首次渲染时记录起始时间（避免 useRef 初始化时调用 Date.now 违反纯度规则）
	if (startedRef.current === 0) {
		startedRef.current = Date.now()
	}

	const task = data?.task
	const events = (data?.events ?? []) as TaskEvent[]
	const overall = data?.overall ?? 0

	// 同步 startedAt
	useEffect(() => {
		if (task?.startedAt) {
			startedRef.current = new Date(task.startedAt).getTime()
		}
	}, [task?.startedAt])

	// 完成或失败后停止 + 跳转
	// analyze → /report/:scriptId
	useEffect(() => {
		if (!task) return
		if (task.status === 'done' && task.reportId && !stoppedRef.current) {
			stoppedRef.current = true
			const timer = setTimeout(() => {
				if (!scriptId) return
				navigate(`/report/${scriptId}?tab=report`, { replace: true })
			}, 600)
			return () => clearTimeout(timer)
		}
	}, [task, navigate, scriptId])

	// 任务失败且已退款时，刷新余额（refuse stale 缓存，让"已退回 X 积分，当前余额 Y"展示真实数据）
	useEffect(() => {
		if (task?.status === 'error' && task.creditsRefunded) {
			queryClient.invalidateQueries({ queryKey: creditKeys.balance() })
		}
	}, [task?.status, task?.creditsRefunded, queryClient])

	// 计时器（每秒更新 elapsed）
	useEffect(() => {
		const timer = setInterval(() => {
			setElapsed(Math.round((Date.now() - startedRef.current) / 1000))
		}, 1000)
		return () => clearInterval(timer)
	}, [])

	const nodeStateList = useMemo<NodeViewState[]>(() => {
		const map = new Map<string, NodeViewState>()
		for (const node of ANALYSIS_NODES) {
			map.set(node.id, { ...node, progress: 0, status: 'pending' })
		}
		for (const event of events) {
			if (!event.nodeId || !map.has(event.nodeId)) continue
			const cur = map.get(event.nodeId)!
			if (event.type === 'node_start') {
				map.set(event.nodeId, {
					...cur,
					status: 'running',
					progress: Math.max(cur.progress, 3),
					lastMessage: event.message
				})
			} else if (event.type === 'node_progress') {
				map.set(event.nodeId, {
					...cur,
					status: 'running',
					progress: Math.max(cur.progress, event.percent ?? 0),
					lastMessage: event.message
				})
			} else if (event.type === 'node_done') {
				map.set(event.nodeId, {
					...cur,
					status: 'done',
					progress: 100,
					lastMessage: event.message
				})
			} else if (event.type === 'node_error') {
				map.set(event.nodeId, {
					...cur,
					status: 'error',
					progress: Math.max(cur.progress, 100),
					lastMessage: event.message
				})
			}
		}

		// 兜底：task 整体失败时，把仍处于 running/pending 的节点统一标记为 error。
		// Why：useTaskStatus 在 status==='error' 时立即停止轮询，若 node_error 事件
		// 此刻尚未落库，节点卡片会永远停留在「分析中」。
		const taskFailed = task?.status === 'error'
		if (!taskFailed) {
			return ANALYSIS_NODES.map((n) => map.get(n.id)!)
		}
		const fallbackMessage = task?.errorMessage ?? '分析失败'
		return ANALYSIS_NODES.map((n) => {
			const cur = map.get(n.id)!
			if (cur.status === 'done' || cur.status === 'error') return cur
			return {
				...cur,
				status: 'error',
				progress: Math.max(cur.progress, 100),
				lastMessage: cur.lastMessage ?? fallbackMessage
			}
		})
	}, [events, task?.status, task?.errorMessage])

	const finishedCount = nodeStateList.filter(
		(n) => n.status === 'done'
	).length
	const currentNode =
		nodeStateList.find((n) => n.status === 'running') ?? null
	const currentNodeIndex = currentNode
		? nodeStateList.findIndex((n) => n.id === currentNode.id)
		: finishedCount
	const timeline = useMemo(() => buildTimeline(events), [events])

	// 过程记录：新事件到来时，自动滚动到最新一条
	useEffect(() => {
		const el = recordListRef.current
		if (!el) return
		el.scrollTop = el.scrollHeight
	}, [timeline.length])

	const mm = Math.floor(elapsed / 60)
		.toString()
		.padStart(2, '0')
	const ss = (elapsed % 60).toString().padStart(2, '0')

	const errMessage =
		task?.status === 'error'
			? task.errorMessage ?? '分析失败'
			: error
				? error instanceof Error
					? error.message
					: '查询失败'
				: null

	const stopped = task?.status === 'canceled'
	const failed = task?.status === 'error' || Boolean(error)
	const live = !failed && (task?.status === 'running' || task?.status === 'pending')
	const heading = failed ? '分析异常' : stopped ? '分析已停止' : task?.status === 'done' ? '评估报告已生成' : '正在分析剧本'

	return (
		<div
			style={{
				padding: '0 0 32px',
				minHeight: 'calc(100vh - 72px)',
				position: 'relative',
				zIndex: 1
			}}
		>
			<PageBackground decorLevel="L2" />
			<div
				className="mx-auto flex w-full max-w-[1480px] flex-col gap-6"
				style={{ position: 'relative', zIndex: 1 }}
			>
				<section className="ws-run">
					<div className="ws-run-head">
						<span>剧本评估　/　{task?.fileName ?? taskId?.slice(0, 8)}</span>
						{live && <button type="button" onClick={handleStop} disabled={stopMutation.isPending}>
							{stopMutation.isPending ? '停止中…' : '停止分析'}
						</button>}
					</div>
					<div className="ws-run-main">
						<h1>{heading}</h1>
						<strong><AnimatedProgress.Label value={overall} /></strong>
					</div>
					<AnimatedProgress value={overall} height={7} showShimmer={live} showStripes={false} showEdgeGlow={false} isError={failed} style={{ background:'rgba(255,255,255,.2)' }} />
					<div className="ws-run-foot">
						<span>{live && currentNode ? `0${currentNodeIndex + 1}　${currentNode.name}` : `共 ${nodeStateList.length} 个阶段`}</span>
						<span>已完成 {finishedCount} / {nodeStateList.length}　 ·　 用时 {mm}:{ss}</span>
					</div>
				</section>
				<section className="review-columns">
					<div className="ws-sheet ws-steps">
						<h2>分析阶段</h2>
						{nodeStateList.map((node, index) => (
							<NodeCard key={node.id} node={node} index={index} stopped={stopped} />
						))}
					</div>
					<aside
						className="ws-sheet"
						style={{
							padding: '20px',
							alignSelf: 'start',
							maxHeight: 'clamp(420px, 60vh, 640px)',
							display: 'flex',
							flexDirection: 'column'
						}}
					>

						<div
							className="mb-6 text-lg font-semibold"
							style={{ color: 'var(--color-text)' }}
						>
							过程记录
						</div>

						<div
							ref={recordListRef}
							className="flex flex-col"
							style={{
								flex: '1 1 auto',
								minHeight: 0,
								overflowY: 'auto',
								paddingRight: '4px'
							}}
						>
							{timeline.length ? (
								timeline.map((item, index) => (
									<TimelineCard
										key={item.key}
										item={item}
										isLast={index === timeline.length - 1}
									/>
								))
							) : (
								<div
									className="font-sans text-sm"
									style={{ color: 'var(--color-text-muted)' }}
								>
									正在等待第一条任务事件。
								</div>
							)}
						</div>

						{/* 失败退款提示：task.status="error" 显示 */}
						{task?.status === "error" && (
							task.creditsRefunded ? (
								<div
									className="mt-5 rounded-[12px] px-4 py-3 font-sans text-sm"
									style={{
										color: 'var(--color-success)',
										background: 'rgba(34 197 94 / 8%)',
										border: '1px solid rgba(34 197 94 / 24%)'
									}}
								>
									本次分析未完成，已退回 {fmtCredits(2000)} 积分，当前余额{' '}
									{fmtCredits(balance)}
								</div>
							) : (
								<div
									className="mt-5 rounded-[12px] px-4 py-3 font-sans text-sm"
									style={{
										color: 'var(--color-warning)',
										background: 'rgba(234 179 8 / 8%)',
										border: '1px solid rgba(234 179 8 / 24%)'
									}}
								>
									退款处理中…
								</div>
							)
						)}

						{errMessage && (
							<div
								className="mt-5 rounded-[12px] px-4 py-3 font-sans text-sm"
								style={{
									color: 'var(--color-primary)',
									background: 'rgba(96,75,255,0.08)',
									border: '1px solid rgba(96,75,255,0.14)'
								}}
							>
								{errMessage}
								{/* 重试按钮 */}
								{task &&
									'mode' in task &&
									task.mode && (
										<button
											type="button"
											onClick={handleRetry}
											disabled={retryMutation.isPending}
											className="ml-3 underline"
											style={{ color: 'var(--color-primary-hover)' }}
										>
											{retryMutation.isPending
												? '重试中…'
												: `重试（${task.mode === 'ultra'
													? '极速'
													: task.mode ===
														'fast'
														? '快速'
														: '标准'
												}模式）`}
										</button>
									)}
								<button
									type="button"
									onClick={() => navigate('/upload')}
									className="ml-3 underline"
									style={{ color: 'var(--color-primary-hover)' }}
								>
									返回上传页
								</button>
							</div>
						)}

						{/* 已停止状态：task.status="canceled" 显示 */}
						{task?.status === "canceled" && (
							<div
								className="mt-5 rounded-[12px] px-4 py-3 font-sans text-sm"
								style={{
									color: 'var(--color-text-muted)',
									background: 'rgba(84,84,97,0.06)',
									border: '1px solid rgba(84,84,97,0.12)'
								}}
							>
								已停止分析
								{task && 'mode' in task && task.mode && (
									<button
										type="button"
										onClick={handleRetry}
										disabled={retryMutation.isPending}
										className="ml-3 underline"
										style={{ color: 'var(--color-primary-hover)' }}
									>
										{retryMutation.isPending
											? '重试中…'
											: `重新分析（${task.mode === 'ultra'
												? '极速'
												: task.mode === 'fast'
													? '快速'
													: '标准'
											}模式）`}
									</button>
								)}
								<button
									type="button"
									onClick={() => navigate('/history')}
									className="ml-3 underline"
									style={{ color: 'var(--color-primary-hover)' }}
								>
									返回历史
								</button>
							</div>
						)}
					</aside>
				</section>
			</div>
		</div>
	)
}

function NodeCard({node, index, stopped}: {node: NodeViewState; index: number; stopped: boolean}) {
	const state = stopped && node.status !== 'done' ? 'canceled' : node.status
	return (
		<div className="ws-step" data-state={state}>
			<span>{state === 'done' ? <Check size={15} /> : state === 'error' ? <CircleAlert size={16} /> : String(index+1).padStart(2,'0')}</span>
			<div>
				<b>{node.name}</b>
				<p>{node.lastMessage && state !== 'done' ? summarizeNodeMessage(node.lastMessage) : node.desc}</p>
			</div>
			<small>{state === 'running' ? <><Loader2 className="animate-spin" size={14} />分析中 {node.progress}%</> :
				state === 'done' ? '已完成' : state === 'error' ? '异常' : state === 'canceled' ? '已停止' : '等待中'}</small>
		</div>
	)
}

function TimelineCard({
	item,
	isLast,
}: {
	item: TimelineItem
	isLast: boolean
}) {
	// 节点配色：根据 tone 区分状态
	const nodeColor =
		item.tone === 'error'
			? 'var(--color-danger)'
			: item.tone === 'running'
				? 'var(--color-primary)'
				: item.tone === 'done'
					? 'rgba(96,75,255,0.55)'
					: 'var(--color-text-subtle)'
	const isPulsing = item.tone === 'running'

	return (
		<div className="relative flex" style={{ minHeight: '40px' }}>
			{/* 左：时间戳（固定宽度，mono 字体） */}
			<div
				className="font-mono text-[11px]"
				style={{
					width: '52px',
					flexShrink: 0,
					paddingTop: '3px',
					color: 'var(--color-text-subtle)',
					letterSpacing: '0.02em',
					fontVariantNumeric: 'tabular-nums',
				}}
			>
				{item.time}
			</div>

			{/* 中：轨道（节点 + 垂直连接线） */}
			<div
				className="relative flex flex-col items-center"
				style={{ width: '14px', flexShrink: 0 }}
			>
				{/* 节点圆点 */}
				<div
					style={{
						width: '8px',
						height: '8px',
						borderRadius: '50%',
						background: nodeColor,
						marginTop: '6px',
						boxShadow: isPulsing
							? '0 0 0 4px rgba(96,75,255,0.12)'
							: 'none',
						animation: isPulsing
							? 'timeline-pulse 1.6s ease-in-out infinite'
							: 'none',
						zIndex: 1,
					}}
				/>
				{/* 垂直连接线：从节点下方延伸到下一项 */}
				{!isLast && (
					<div
						style={{
							position: 'absolute',
							top: '14px',
							bottom: '-10px',
							width: '1px',
							background: 'rgba(84,84,97,0.14)',
							left: '50%',
							transform: 'translateX(-50%)',
						}}
					/>
				)}
			</div>

			{/* 右：内容（标签 + 消息） */}
			<div
				className="flex-1"
				style={{
					paddingBottom: isLast ? '0' : '14px',
					paddingLeft: '4px',
				}}
			>

				<div
					className="font-sans text-sm"
					style={{ color: 'var(--color-text)', lineHeight: 1.6 }}
				>
					{item.message}
				</div>
			</div>
		</div>
	)
}

function summarizeNodeMessage(message: string): string {
	return message
		.replace('· 正在整理输入内容', '：正在整理你上传的剧本内容')
		.replace('· 已构建分析提示词', '：本阶段提示词已经准备完成')
		.replace('· 正在调用知识库', '：正在调用知识库生成结果')
		.replace(
			'· 正在整理知识库返回结果',
			'：知识库已经返回，正在整理输出内容'
		)
		.replace('· 完成', '：本阶段已完成')
}

function buildTimeline(events: TaskEvent[]): TimelineItem[] {
	const filtered = events.filter((event) => {
		if (event.type === 'log') return true
		if (
			event.type === 'node_start' ||
			event.type === 'node_done' ||
			event.type === 'node_error'
		)
			return true
		if (
			event.type === 'node_progress' &&
			(event.percent === 52 || event.percent === 82)
		)
			return true
		return false
	})
	// 最新事件排在最下面：保持时间正序（旧 → 新），仅截取最近 12 条避免无限增长
	return filtered.slice(-12).map((event, index) => ({
		key: `${event.ts}-${event.nodeId || event.type}-${index}`,
		label: event.nodeName || event.nodeId || renderEventLabel(event.type),
		message: event.message
			? summarizeNodeMessage(event.message)
			: renderEventLabel(event.type),
		time: new Date(event.ts).toLocaleTimeString('zh-CN', {
			hour12: false
		}),
		tone:
			event.type === 'node_error' || event.type === 'task_error'
				? 'error'
				: event.type === 'node_done' || event.type === 'task_done'
					? 'done'
					: event.type === 'log'
						? 'neutral'
						: 'running'
	}))
}

function renderEventLabel(type: string): string {
	if (type === 'node_start') return '开始分析'
	if (type === 'node_progress') return '处理中'
	if (type === 'node_done') return '该节点完成'
	if (type === 'task_done') return '全部分析完成'
	if (type === 'task_error') return '任务失败'
	return type
}
