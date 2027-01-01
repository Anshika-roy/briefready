export type Role = 'Client' | 'Project Manager' | 'Admin' | 'Partner'

export interface User {
  id: string
  numeric_id: number
  email: string
  name: string
  role: Role
  active: boolean
  on: boolean
  expertise: string
  skill: string
  organization: string
  availability: string
  max_workload: number
  active_projects?: number
  project_ids?: string[]
  created: string
}

export interface RequirementItem {
  id: number
  cat:
    | 'Objective'
    | 'Functional'
    | 'Non-functional'
    | 'Constraint'
    | 'Deliverable'
    | 'Missing'
    | 'Ambiguous'
    | 'Conflict'
    | string
  text: string
  why: string
  q: string
  src: string
  conf: string
  ans: string
  state: 'pending' | 'confirmed' | 'rejected'
  updated?: string
}

export interface KeywordHit {
  term: string
  category: string
  reason: string
}

export interface PipelineStage {
  stage: string
  status: string
  detail: string
}

export interface DocItem {
  id: number
  n: string
  filename: string
  type: string
  size_bytes: number
  date: string
  why: string
  purpose: string
  summary: string
  relevance: string
  st: string
  review_status: string
  review_note: string
  is_request: boolean
  uploader: string
  has_file: boolean
}

export interface CommentItem {
  id: number
  author_id: string
  who: string
  role: string
  body: string
  created: string
}

export interface TimelineEntry {
  id: number
  status: string
  note: string
  actor: string
  created: string
}

export interface ClarificationQ {
  id: number
  requirement_id: number | null
  question: string
  category: string
  status: string
  created: string
  answers: { id: number; user: string; answer: string; created: string }[]
}

export interface RevisionItem {
  id: number
  reviewer: string
  reason: string
  missing_items: string
  deadline: string
  resolved: boolean
  created: string
}

export interface DeliverableItem {
  id: number
  title: string
  description: string
  due_date: string
  status: 'Pending' | 'In Progress' | 'In Review' | 'Completed'
  updated_by: string
  updated: string
}

export interface ProjectMetrics {
  total_items: number
  confirmed: number
  pending: number
  rejected: number
  missing: number
  ambiguous: number
  conflicts: number
  docs_count: number
  completion_pct: number
}

export interface Project {
  id: string
  numeric_id: number
  name: string
  desc: string
  cat: string
  obj: string
  aud: string
  deliv: string
  date: string
  budget: string
  links: string
  notes: string
  status: string
  feedback: string
  revision_deadline: string
  owner: string
  owner_name: string
  partner: string
  partner_name: string
  partner_ids: string[]
  pm: string
  pm_name: string
  pref: string
  pref_name: string
  ai_mode: string
  ai_summary: string
  ai_last_run: string
  created: string
  updated: string
  submitted: string
  metrics: ProjectMetrics
  items: RequirementItem[]
  history: string[]
  timeline: TimelineEntry[]
  docs: DocItem[]
  ai_keywords?: KeywordHit[]
  ai_pipeline?: PipelineStage[]
  comments?: CommentItem[]
  questions?: ClarificationQ[]
  revisions?: RevisionItem[]
  versions?: { id: number; version_num: number; note: string; actor: string; created: string }[]
  deliverables?: DeliverableItem[]
}

export interface NotificationItem {
  id: number
  to: string
  project_id: string
  title: string
  text: string
  x: string
  is_read: boolean
  t: string
}

export interface ActivityLogItem {
  id: number
  actor: string
  action: string
  project_id: string
  details: string
  created: string
}

export interface AnalyticsData {
  total_users: number
  active_users: number
  by_role: Record<string, number>
  total_projects: number
  by_status: Record<string, number>
  by_category: Record<string, number>
  ai_mode: string
}

export interface AnalysisPreview {
  mode: string
  mode_label: string
  summary: string
  requirements: Omit<RequirementItem, 'id' | 'ans' | 'state'>[]
  keywords: KeywordHit[]
  pipeline: PipelineStage[]
}

export const ALL_STATUSES = [
  'Draft',
  'AI Analysis Pending',
  'Clarification Required',
  'Ready for Review',
  'Under Project Manager Review',
  'Revision Requested',
  'Approved',
  'Declined',
  'In Progress',
  'Completed',
] as const

export const EDITABLE_STATUSES = new Set([
  'Draft',
  'AI Analysis Pending',
  'Clarification Required',
  'Revision Requested',
])
