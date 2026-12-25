import type { Operation } from 'fast-json-patch'
import type { ClassroomThemeColor } from '@/lib/classroom-theme'
import type { ClassroomFeatureVisibility } from '@/lib/classroom-feature-visibility'
import type { GradingProvenance } from '@/lib/grading/contracts'

export type UserRole = 'student' | 'teacher'

export type AttendanceStatus = 'present' | 'absent' | 'pending'

export type MoodEmoji = '😊' | '🙂' | '😐' | '😟' | '😢'

export type ClassroomJoinPolicy = 'roster' | 'open_join'

export type RosterJoinSource = 'manual' | 'csv' | 'open_join'

export interface User {
  id: string
  email: string
  role: UserRole
  email_verified_at: string | null
  password_hash: string | null
  created_at: string
}

export type VerificationPurpose = 'signup' | 'reset_password'

export interface VerificationCode {
  id: string
  user_id: string
  code_hash: string
  purpose: VerificationPurpose
  expires_at: string
  attempts: number
  used_at: string | null
  handoff_token_hash: string | null
  handoff_expires_at: string | null
  handoff_consumed_at: string | null
  created_at: string
}

export interface Session {
  id: string
  user_id: string
  token: string
  expires_at: string
  created_at: string
}

export type LessonPlanVisibility = 'current_week' | 'one_week_ahead' | 'all'

export type PublishedCourseSiteLessonPlanScope = 'current_week' | 'one_week_ahead' | 'all'

export interface PlannedCourseSiteConfig {
  overview: boolean
  outline: boolean
  resources: boolean
  assignments: boolean
  tests: boolean
  lesson_plans: boolean
}

export interface ActualCourseSiteConfig extends PlannedCourseSiteConfig {
  announcements: boolean
  lesson_plan_scope: PublishedCourseSiteLessonPlanScope
}

export interface ClassroomBlueprintOrigin {
  blueprint_id: string
  blueprint_title: string
  package_manifest_version: string
  package_exported_at: string
  blueprint_content_revision?: number
  blueprint_version_id?: string
  blueprint_version_number?: number
}

export interface Classroom {
  id: string
  teacher_id: string
  title: string
  class_code: string
  theme_color: ClassroomThemeColor
  position?: number
  term_label: string | null
  allow_enrollment: boolean
  join_policy: ClassroomJoinPolicy
  start_date: string | null // YYYY-MM-DD, inclusive
  end_date: string | null // YYYY-MM-DD, inclusive
  lesson_plan_visibility: LessonPlanVisibility
  feature_visibility: ClassroomFeatureVisibility
  blueprint_source_revision: number
  source_blueprint_id: string | null
  source_blueprint_version_id?: string | null
  authoring_guidance_version_id?: string | null
  source_blueprint_origin: ClassroomBlueprintOrigin | null
  actual_site_slug: string | null
  actual_site_published: boolean
  actual_site_config: ActualCourseSiteConfig
  course_overview_markdown: string
  course_outline_markdown: string
  archived_at: string | null
  created_at: string
  updated_at: string
}

export interface LessonPlan {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  classroom_id: string
  date: string // YYYY-MM-DD
  content: TiptapContent
  content_markdown: string | null
  created_at: string
  updated_at: string
}

export interface StudentProfile {
  id: string
  user_id: string
  student_number: string | null
  first_name: string
  last_name: string
  created_at: string
}

export interface ClassroomEnrollment {
  id: string
  classroom_id: string
  student_id: string
  created_at: string
}

export interface ClassDay {
  id: string
  classroom_id: string
  date: string  // YYYY-MM-DD
  prompt_text: string | null
  is_class_day: boolean
}

export interface Entry {
  id: string
  student_id: string
  classroom_id: string
  date: string  // YYYY-MM-DD
  text: string
  rich_content: TiptapContent | null
  version: number
  minutes_reported: number | null
  mood: MoodEmoji | null
  created_at: string
  updated_at: string
  on_time: boolean
}

export interface SessionData {
  auth?: {
    token: string
    version: 3
  }
}

export interface AuthenticatedUser {
  id: string
  email: string
  role: UserRole
  authSource: 'password' | 'workos'
  workosUserId?: string
}

export interface AttendanceRecord {
  student_email: string
  student_id: string
  student_first_name: string
  student_last_name: string
  dates: Record<string, AttendanceStatus>  // date -> status
  summary: {
    present: number
    absent: number
  }
}

export type Semester = 'semester1' | 'semester2'

export interface SemesterRange {
  start: string  // MM-DD
  end: string    // MM-DD
}

// Tiptap rich text editor types
export interface TiptapContent {
  type: 'doc'
  attrs?: Record<string, unknown>
  content?: TiptapNode[]
}

export interface TiptapNode {
  type: string
  attrs?: Record<string, any>
  content?: TiptapNode[]
  marks?: TiptapMark[]
  text?: string
}

export interface TiptapMark {
  type: string
  attrs?: Record<string, any>
}

export type AssignmentReleaseSchedule = { id: string; scheduled_for: string } & (
  | { state: 'pending'; notice_code: null }
  | { state: 'suppressed'; notice_code: 'access_unavailable' | 'classroom_unavailable' | 'deadline_before_schedule' }
)

export type CalendarAssignment = Pick<Assignment, 'id' | 'title' | 'due_at' | 'is_draft'>

export interface Assignment {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  classroom_id: string
  title: string
  description: string
  instructions_markdown: string | null  // Canonical teacher-authored markdown instructions
  rich_instructions: TiptapContent | null  // Rich text instructions
  due_at: string  // ISO 8601 timestamp
  position: number
  is_draft: boolean  // Whether assignment is a draft (not visible to students)
  released_at: string | null  // When the assignment was released to students
  release_schedule?: AssignmentReleaseSchedule | null // Owner-only schedule state
  track_authenticity: boolean
  points_possible?: number
  include_in_final?: boolean
  gradebook_weight?: number
  created_by: string
  created_at: string
  updated_at: string
  submission_requirements?: AssignmentSubmissionRequirement[]
}

export type AssignmentSubmissionRequirementType = 'repo_link' | 'link' | 'image'

export type AssignmentArtifactValidationStatus =
  | 'missing'
  | 'pending'
  | 'valid'
  | 'warning'
  | 'invalid'
  | 'inaccessible'

export interface AssignmentSubmissionRequirement {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  assignment_id: string
  type: AssignmentSubmissionRequirementType
  label: string
  instructions: string
  required: boolean
  position: number
  validation_policy_json: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface AssignmentSubmissionArtifact {
  id: string
  assignment_doc_id: string
  requirement_id: string
  student_id: string
  type: AssignmentSubmissionRequirementType
  url: string | null
  storage_path: string | null
  metadata_json: Record<string, unknown>
  validation_status: AssignmentArtifactValidationStatus
  validation_message: string | null
  validated_at: string | null
  created_at: string
  updated_at: string
}

export interface AuthenticityFlag {
  timestamp: string
  wordDelta: number
  seconds: number
  wps: number
  reason: 'paste' | 'high_wps'
}

export interface AssignmentDoc {
  id: string
  assignment_id: string
  student_id: string
  content: TiptapContent  // Rich text content (JSONB)
  repo_url: string | null
  github_username: string | null
  is_submitted: boolean
  submitted_at: string | null
  viewed_at: string | null
  score_completion: number | null
  score_thinking: number | null
  score_workflow: number | null
  feedback: string | null
  teacher_feedback_draft: string | null
  teacher_feedback_draft_updated_at: string | null
  feedback_returned_at: string | null
  ai_feedback_suggestion: string | null
  ai_feedback_suggested_at: string | null
  ai_feedback_model: string | null
  ai_grading_provenance?: GradingProvenance | null
  teacher_cleared_at: string | null
  graded_at: string | null
  graded_by: string | null
  returned_at: string | null
  authenticity_score: number | null
  authenticity_flags: AuthenticityFlag[] | null
  created_at: string
  updated_at: string
}

export interface AssignmentDocWithArtifacts extends AssignmentDoc {
  submission_artifacts?: AssignmentSubmissionArtifact[]
}

export type AssignmentDocHistoryTrigger = 'autosave' | 'blur' | 'submit' | 'baseline' | 'restore'

export type JsonPatchOperation = Operation

export interface AssignmentDocHistoryEntry {
  id: string
  assignment_doc_id: string
  patch: JsonPatchOperation[] | null
  snapshot: TiptapContent | null
  word_count: number
  char_count: number
  paste_word_count: number | null
  keystroke_count: number | null
  trigger: AssignmentDocHistoryTrigger
  created_at: string
}

// Assignment status for display
export type AssignmentStatus =
  | 'not_started'
  | 'in_progress'
  | 'in_progress_late'
  | 'submitted_on_time'
  | 'submitted_late'
  | 'graded'
  | 'returned'
  | 'resubmitted'

// Extended types for UI display
export interface AssignmentWithStatus extends Assignment {
  gradebook_code?: string
  status: AssignmentStatus
  doc?: AssignmentDoc
}

export interface AssignmentDocWithStudent extends AssignmentDoc {
  student_email: string
  student_name: string | null  // From student_profiles, null if not set
  status: AssignmentStatus
}

export interface AssignmentStats {
  total_students: number
  /** Legacy mailbox count. Includes only submissions still awaiting return. */
  submitted: number
  late: number
  /** Counts for the full teacher list. Older cached responses may omit this. */
  progress?: {
    submitted: number
    review: number
    resubmitted: number
    ready: number
    returned: number
  }
}

export type AssignmentFeedbackEntryKind = 'teacher_feedback' | 'grading_feedback'

export interface AssignmentFeedbackEntry {
  id: string
  assignment_id: string
  student_id: string
  entry_kind: AssignmentFeedbackEntryKind
  author_type: 'teacher' | 'ai'
  body: string
  returned_at: string
  created_at: string
  created_by: string | null
}

export type AssignmentAiGradingRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'failed'

export type AssignmentAiGradingItemStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'skipped'
  | 'failed'

export type AssignmentAiGradingSkipReason = 'missing_doc' | 'empty_doc'

export interface AssignmentAiGradingRunErrorSample {
  student_id: string | null
  code: string | null
  message: string
}

export interface AssignmentAiGradingRun {
  id: string
  assignment_id: string
  status: AssignmentAiGradingRunStatus
  triggered_by: string
  model: string | null
  gradex_run_id?: string | null
  gradex_idempotency_key?: string | null
  gradex_status?: string | null
  gradex_submitted_at?: string | null
  gradex_last_polled_at?: string | null
  requested_student_ids_json: string[]
  selection_hash: string
  requested_count: number
  gradable_count: number
  processed_count: number
  completed_count: number
  skipped_missing_count: number
  skipped_empty_count: number
  failed_count: number
  error_samples_json: AssignmentAiGradingRunErrorSample[]
  worker_contract_version: number
  lease_token: string | null
  lease_expires_at: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface AssignmentAiGradingRunItem {
  id: string
  run_id: string
  assignment_id: string
  student_id: string
  assignment_doc_id: string | null
  assignment_doc_updated_at: string | null
  assignment_source_fingerprint: string | null
  gradex_submission_id: string | null
  queue_position: number
  status: AssignmentAiGradingItemStatus
  skip_reason: AssignmentAiGradingSkipReason | null
  attempt_count: number
  next_retry_at: string | null
  last_error_code: string | null
  last_error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface AssignmentAiGradingRunSummary {
  id: string
  assignment_id: string
  status: AssignmentAiGradingRunStatus
  model: string | null
  requested_count: number
  gradable_count: number
  processed_count: number
  completed_count: number
  skipped_missing_count: number
  skipped_empty_count: number
  failed_count: number
  pending_count: number
  next_retry_at: string | null
  error_samples: AssignmentAiGradingRunErrorSample[]
  started_at: string | null
  completed_at: string | null
  created_at: string
}

export type TestAiGradingRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'failed'

export type TestAiGradingItemStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'

export interface TestAiGradingRunErrorSample {
  student_id: string | null
  code: string | null
  message: string
}

export interface TestAiGradingRun {
  id: string
  test_id: string
  status: TestAiGradingRunStatus
  triggered_by: string
  model: string | null
  prompt_guideline_override: string | null
  requested_student_ids_json: string[]
  selection_hash: string
  requested_count: number
  eligible_student_count: number
  queued_response_count: number
  processed_count: number
  completed_count: number
  skipped_unanswered_count: number
  skipped_already_graded_count: number
  failed_count: number
  error_samples_json: TestAiGradingRunErrorSample[]
  lease_token: string | null
  lease_expires_at: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface TestAiGradingRunItem {
  id: string
  run_id: string
  test_id: string
  student_id: string
  question_id: string
  response_id: string
  response_revision: number
  question_grading_snapshot: Record<string, unknown> | null
  queue_position: number
  status: TestAiGradingItemStatus
  attempt_count: number
  next_retry_at: string | null
  last_error_code: string | null
  last_error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface TestAiGradingRunSummary {
  id: string
  test_id: string
  status: TestAiGradingRunStatus
  model: string | null
  prompt_guideline_override: string | null
  requested_count: number
  eligible_student_count: number
  queued_response_count: number
  processed_count: number
  completed_count: number
  completed_student_count?: number
  skipped_student_count?: number
  skipped_unanswered_count: number
  skipped_already_graded_count: number
  failed_count: number
  pending_count: number
  next_retry_at: string | null
  error_samples: TestAiGradingRunErrorSample[]
  started_at: string | null
  completed_at: string | null
  created_at: string
}

export type RepoReviewProvider = 'github'
export type RepoReviewRunStatus = 'queued' | 'running' | 'completed' | 'failed'
export type AssignmentRepoTargetSelectionMode = 'auto' | 'teacher_override'
export type AssignmentRepoTargetValidationStatus =
  | 'missing'
  | 'ambiguous'
  | 'valid'
  | 'invalid'
  | 'private'
  | 'inaccessible'
export type RepoReviewSemanticCategory =
  | 'feature'
  | 'bugfix'
  | 'test'
  | 'refactor'
  | 'docs'
  | 'styling'
  | 'config'
  | 'generated'

export interface AssignmentRepoReviewConfig {
  assignment_id: string
  provider: RepoReviewProvider
  repo_owner: string
  repo_name: string
  default_branch: string
  review_start_at: string | null
  review_end_at: string | null
  include_pr_reviews: boolean
  config_json: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface UserGitHubIdentity {
  id: string
  user_id: string
  github_login: string | null
  commit_emails: string[]
  validation_status?: 'unvalidated' | 'valid' | 'invalid' | 'inaccessible'
  validation_message?: string | null
  validated_at?: string | null
  created_at: string
  updated_at: string
}

export interface AssignmentRepoTarget {
  id: string
  assignment_id: string
  student_id: string
  selected_repo_url: string | null
  override_github_username: string | null
  repo_owner: string | null
  repo_name: string | null
  selection_mode: AssignmentRepoTargetSelectionMode
  validation_status: AssignmentRepoTargetValidationStatus
  validation_message: string | null
  validated_at: string | null
  created_at: string
  updated_at: string
}

export interface RepoReviewWarning {
  code: string
  message: string
  student_id?: string
  github_login?: string
}

export interface AssignmentRepoReviewRun {
  id: string
  assignment_id: string
  repo_owner: string | null
  repo_name: string | null
  status: RepoReviewRunStatus
  triggered_by: string
  started_at: string
  completed_at: string | null
  source_ref: string | null
  metrics_version: string
  prompt_version: string
  model: string | null
  warnings_json: RepoReviewWarning[]
  created_at: string
}

export interface RepoReviewTimelinePoint {
  date: string
  weighted_contribution: number
  commit_count: number
}

export interface RepoReviewEvidenceItem {
  type: 'commit' | 'pull_request' | 'review' | 'issue'
  id: string
  title: string
  url?: string
  authored_at?: string
  summary?: string
  category?: RepoReviewSemanticCategory
}

export interface RepoReviewSemanticBreakdown {
  feature: number
  bugfix: number
  test: number
  refactor: number
  docs: number
  styling: number
  config: number
  generated: number
}

export interface AssignmentRepoReviewResult {
  id: string
  run_id: string
  assignment_id: string
  student_id: string
  github_login: string | null
  commit_count: number
  active_days: number
  session_count: number
  burst_ratio: number
  weighted_contribution: number
  relative_contribution_share: number
  spread_score: number
  iteration_score: number
  semantic_breakdown_json: Partial<RepoReviewSemanticBreakdown>
  timeline_json: RepoReviewTimelinePoint[]
  evidence_json: RepoReviewEvidenceItem[]
  draft_score_completion: number | null
  draft_score_thinking: number | null
  draft_score_workflow: number | null
  draft_feedback: string | null
  confidence: number
  created_at: string
}

export interface ClassroomResources {
  id: string
  classroom_id: string
  content: TiptapContent
  updated_at: string
  updated_by: string | null
}

export interface CourseBlueprint {
  id: string
  teacher_id: string
  content_revision: number
  authority_mode?: 'pika' | 'repository'
  latest_version_number?: number
  title: string
  subject: string
  grade_level: string
  course_code: string
  term_template: string
  overview_markdown: string
  outline_markdown: string
  resources_markdown: string
  authoring_guidance: import('@/lib/course-blueprint-authoring-guidance').CourseBlueprintAuthoringGuidance
  gradebook_use_weights: boolean
  gradebook_assignments_weight: number
  gradebook_tests_weight: number
  planned_site_slug: string | null
  planned_site_published: boolean
  planned_site_config: PlannedCourseSiteConfig
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintVersion {
  id: string
  course_blueprint_id: string
  version_number: number
  source_draft_revision: number
  snapshot_schema_version: number
  snapshot_json: Record<string, unknown>
  snapshot_sha256: string
  source_kind: 'pika' | 'classroom' | 'package' | 'repository' | 'ai'
  source_metadata: Record<string, unknown>
  created_by: string
  created_at: string
}

export interface CourseBlueprintAssignment {
  id: string
  artifact_id: string
  course_blueprint_id: string
  title: string
  instructions_markdown: string
  submission_requirements_json: Array<{
    id?: string
    type: AssignmentSubmissionRequirementType
    label?: string | null
    instructions?: string | null
    required?: boolean | null
    position?: number | null
    validation_policy_json?: Record<string, unknown> | null
  }>
  default_due_days: number
  default_due_time: string
  points_possible: number | null
  gradebook_weight: number
  include_in_final: boolean
  is_draft: boolean
  track_authenticity: boolean
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintAssessment {
  id: string
  artifact_id: string
  course_blueprint_id: string
  assessment_type: TestAssessmentType
  title: string
  content: Record<string, unknown>
  documents: TestDocument[]
  points_possible: number | null
  gradebook_weight: number
  include_in_final: boolean
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintLessonTemplate {
  id: string
  artifact_id: string
  course_blueprint_id: string
  title: string
  content_markdown: string
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintMaterial {
  id: string
  artifact_id: string
  course_blueprint_id: string
  title: string
  content_markdown: string
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintSurveyQuestion {
  id: string
  question_type: SurveyQuestionType
  question_text: string
  options: string[]
  response_max_chars: number
  position: number
}

export interface CourseBlueprintSurvey {
  id: string
  artifact_id: string
  course_blueprint_id: string
  title: string
  show_results: boolean
  dynamic_responses: boolean
  questions_json: CourseBlueprintSurveyQuestion[]
  position: number
  created_at: string
  updated_at: string
}

export interface CourseBlueprintDetail extends CourseBlueprint {
  assignments: CourseBlueprintAssignment[]
  assessments: CourseBlueprintAssessment[]
  lesson_templates: CourseBlueprintLessonTemplate[]
  materials: CourseBlueprintMaterial[]
  surveys: CourseBlueprintSurvey[]
  linked_classrooms: LinkedBlueprintClassroom[]
}

export interface CreateClassroomFromBlueprintInput {
  blueprintId: string
  title: string
  classCode?: string
  termLabel?: string
  themeColor?: ClassroomThemeColor
  semester?: 'semester1' | 'semester2'
  year?: number
  start_date?: string
  end_date?: string
}

// Assessment/Test types
export type TestAssessmentStatus = 'draft' | 'active' | 'closed'
export type TestAssessmentType = 'test'
export type SurveyStatus = 'draft' | 'active' | 'closed'
export type SurveyQuestionType = 'multiple_choice' | 'short_text' | 'link'
export type TestStudentAvailabilityState = 'open' | 'closed'
export type TestFocusEventType =
  | 'away_start'
  | 'away_end'
  | 'route_exit_attempt'
  | 'window_unmaximize_attempt'
export type TestQuestionType = 'multiple_choice' | 'open_response'
export type TestDocumentSource = 'link' | 'upload' | 'text'

export type AssessmentDraftType = 'test'

export type TestDraftQuestion = {
  id: string
  question_type: TestQuestionType
  question_text: string
  options: string[]
  correct_option: number | null
  answer_key: string | null
  sample_solution: string | null
  points: number
  response_max_chars: number
  response_monospace: boolean
}

export type TestDraftContent = {
  title: string
  show_results: boolean
  questions: TestDraftQuestion[]
  question_identity_version?: 1
  source_format?: 'markdown'
  source_markdown?: string
}

export interface TestDocument {
  id: string
  title: string
  source: TestDocumentSource
  url?: string
  storage_bucket?: 'test-documents'
  storage_path?: string
  managed_object_id?: string
  upload_content_type?: string
  content?: string
  snapshot_path?: string
  snapshot_managed_object_id?: string
  snapshot_content_type?: string
  synced_at?: string | null
}
export type TestAiGradingBasis = 'teacher_key' | 'generated_reference'

export interface TestFocusSummary {
  exit_count: number
  away_count: number
  away_total_seconds: number
  route_exit_attempts: number
  window_unmaximize_attempts: number
  last_away_started_at: string | null
  last_away_ended_at: string | null
}

export interface Survey {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  classroom_id: string
  title: string
  status: SurveyStatus
  opens_at: string | null
  show_results: boolean
  dynamic_responses: boolean
  position: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface SurveyQuestion {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  survey_id: string
  question_type: SurveyQuestionType
  question_text: string
  options: string[]
  response_max_chars: number
  position: number
  created_at: string
  updated_at: string
}

export interface SurveyResponse {
  id: string
  survey_id: string
  question_id: string
  student_id: string
  selected_option: number | null
  response_text: string | null
  submitted_at: string
  updated_at: string
}

export type SurveyResponseValue =
  | {
      question_type: 'multiple_choice'
      selected_option: number
    }
  | {
      question_type: 'short_text' | 'link'
      response_text: string
    }

export type StudentSurveyStatus = 'not_started' | 'responded' | 'can_update' | 'can_view_results'

export interface SurveyWithStats extends Survey {
  stats: {
    total_students: number
    responded: number
    questions_count: number
  }
}

export interface StudentSurveyView extends Survey {
  student_status: StudentSurveyStatus
  questions?: SurveyQuestion[]
}

export interface SurveyTextResponseResult {
  response_id: string
  student_id: string
  name?: string | null
  email?: string | null
  response_text: string
  submitted_at: string
  updated_at: string
}

export interface SurveyQuestionResult {
  question_id: string
  question_type: SurveyQuestionType
  question_text: string
  options: string[]
  counts: number[]
  responses: SurveyTextResponseResult[]
  total_responses: number
}

export type CalendarTest = Pick<TestAssessment, 'id' | 'title' | 'status' | 'test_date'>

export interface TestAssessment {
  /** Original tie-breaker when a teacher draft overlays the saved title. */
  gradebook_title?: string
  /** Optional classroom calendar date; has no effect on learner access. */
  test_date?: string | null
  questions_locked_at?: string | null
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  classroom_id: string
  title: string
  assessment_type: TestAssessmentType
  status: TestAssessmentStatus
  opens_at: string | null
  show_results: boolean
  documents?: TestDocument[]
  position: number
  points_possible?: number
  include_in_final?: boolean
  gradebook_weight?: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface TestAssessmentQuestion {
  id: string
  test_id: string
  question_text: string
  options: string[]
  position: number
  question_type?: TestQuestionType
  points?: number
  response_max_chars?: number
  response_monospace?: boolean
  answer_key?: string | null
  sample_solution?: string | null
  correct_option?: number | null
  created_at: string
  updated_at: string
}

export interface TestAssessmentResponse {
  id: string
  test_id: string
  question_id: string
  student_id: string
  selected_option: number
  submitted_at: string
}

export interface TestQuestion {
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  test_id: string
  question_type: TestQuestionType
  question_text: string
  options: string[]
  correct_option: number | null
  answer_key: string | null
  sample_solution: string | null
  points: number
  response_max_chars: number
  response_monospace: boolean
  position: number
  created_at: string
  updated_at: string
}

export type TestResponseDraftValue =
  | {
      question_type: 'multiple_choice'
      selected_option: number
    }
  | {
      question_type: 'open_response'
      response_text: string
    }

export interface TestResponse {
  id: string
  test_id: string
  question_id: string
  revision: number
  student_id: string
  selected_option: number | null
  response_text: string | null
  score: number | null
  feedback: string | null
  graded_at: string | null
  graded_by: string | null
  ai_grading_basis: TestAiGradingBasis | null
  ai_reference_answers: string[] | null
  ai_model: string | null
  ai_suggested_score: number | null
  ai_suggested_feedback: string | null
  submitted_at: string
}

export type TestAttemptHistoryTrigger = 'autosave' | 'blur' | 'submit' | 'baseline'

export interface TestAttempt {
  id: string
  test_id: string
  student_id: string
  responses: Record<string, TestResponseDraftValue>
  is_submitted: boolean
  submitted_at: string | null
  returned_at: string | null
  returned_by: string | null
  authenticity_score: number | null
  authenticity_flags: AuthenticityFlag[] | null
  created_at: string
  updated_at: string
}

export interface TestAttemptHistoryEntry {
  id: string
  test_attempt_id: string
  patch: JsonPatchOperation[] | null
  snapshot: Record<string, TestResponseDraftValue> | null
  word_count: number
  char_count: number
  paste_word_count: number | null
  keystroke_count: number | null
  trigger: TestAttemptHistoryTrigger
  created_at: string
}

// Extended assessment types for UI
export interface TestAssessmentWithQuestions extends TestAssessment {
  questions: TestAssessmentQuestion[]
}

export interface TestAssessmentWithStats extends TestAssessment {
  stats: {
    total_students: number
    responded: number
    submitted?: number
    open_access?: number
    closed_access?: number
    questions_count: number
  }
}

export interface AssessmentEditorSummaryUpdate {
  title: string
  show_results: boolean
  questions_count: number
}

export interface AssessmentWorkspaceSummaryPatch extends Partial<AssessmentEditorSummaryUpdate> {
  status?: TestAssessmentStatus
  test_date?: string | null
}

export type StudentTestStatus = 'not_started' | 'responded' | 'can_view_results'

export interface StudentTestView extends TestAssessment {
  gradebook_code?: string
  student_status: StudentTestStatus
  access_state?: 'open' | 'closed' | null
  effective_access?: 'open' | 'closed'
  questions?: TestAssessmentQuestion[]
  focus_summary?: TestFocusSummary | null
}

export interface TestResultsAggregate {
  question_id: string
  question_text: string
  options: string[]
  counts: number[] // count per option, same index
  total_responses: number
}

// Log summary types
export interface LogSummaryActionItem {
  detail?: string
  text: string
  studentName: string
}

export interface LogSummary {
  id: string
  classroom_id: string
  date: string
  summary_items: {
    policy_version: string
    overview: string
    action_items: { text: string; initials: string; detail: string }[]
  }
  initials_map: Record<string, string>
  entry_count: number
  entries_updated_at: string | null
  model: string
  generated_at: string
  created_at: string
}

// Announcement types
export interface Announcement {
  /** Calendar placement, independent of publication or release time. */
  posted_on?: string | null
  id: string
  classroom_id: string
  title?: string | null
  content: string
  created_by: string
  is_draft: boolean
  published_at: string | null
  scheduled_for: string | null // NULL = published immediately, future timestamp = scheduled
  created_at: string
  updated_at: string
}

export interface ClassworkMaterial {
  /** Calendar placement, independent of publication or release time. */
  posted_on?: string | null
  id: string
  artifact_id?: string
  source_artifact_id?: string | null
  source_blueprint_version_id?: string | null
  classroom_id: string
  title: string
  content: TiptapContent
  is_draft: boolean
  released_at: string | null
  position: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface LinkedBlueprintClassroom {
  id: string
  title: string
  class_code: string
  theme_color: ClassroomThemeColor
  term_label: string | null
  actual_site_slug: string | null
  actual_site_published: boolean
  archived_at: string | null
  created_at: string
  updated_at: string
}

export type BlueprintMergeSuggestionArea =
  | 'overview'
  | 'outline'
  | 'resources'
  | 'assignments'
  | 'tests'
  | 'lesson-plans'
  | 'materials'
  | 'surveys'
  | 'grading'
  | 'site-visibility'
  | 'announcements'

export type BlueprintMergeSuggestionOperation = 'add' | 'update' | 'remove'

export interface BlueprintMergeSuggestionItem {
  key: string
  label: string
  operation: BlueprintMergeSuggestionOperation
  current_summary: string
  proposed_summary: string
}

export interface BlueprintMergeSuggestion {
  area: BlueprintMergeSuggestionArea
  title: string
  summary: string
  items: BlueprintMergeSuggestionItem[]
  preview_markdown?: string
}

export interface BlueprintMergeSuggestionSet {
  classroom_id: string
  classroom_title: string
  classroom_revision: number
  blueprint_id: string
  blueprint_revision: number
  generated_at: string
  suggestions: BlueprintMergeSuggestion[]
}

export interface GradebookSettings {
  classroom_id: string
  use_weights: boolean
  assignments_weight: number
  tests_weight: number
}

export type GradebookAssessmentType = 'assignment' | 'test' | 'item'
export interface GradebookCategory {
  id: string
  name: string
  percentage: number
  default_assessment_weight: number
  position: number
  is_default: boolean
}

export type GradebookAssessmentStatus =
  | 'missing'
  | 'late'
  | 'not_submitted'
  | 'started'
  | 'submitted'
  | 'submitted_late'
  | 'resubmitted'

export interface GradebookAssessmentColumn {
  is_maximum_override?: boolean
  source_possible?: number
  maximum_scale?: number
  assessment_id: string
  assessment_type: GradebookAssessmentType
  code: string
  title: string
  possible: number
  weight: number
  category_id?: string | null
  category_name?: string
  category_percentage?: number | null
  exact_course_weight?: number | null
  scored_count?: number
  returned_count?: number
  include_in_final: boolean
  due_at?: string
  is_draft?: boolean
  status?: 'draft' | 'active' | 'closed' | null
}

export interface GradebookAssessmentCell {
  returned_at?: string | null
  assessment_id: string
  assessment_type: GradebookAssessmentType
  earned: number | null
  /** Unrounded earned points for grade calculations; display uses earned. */
  calculation_earned?: number | null
  possible: number
  percent: number | null
  is_graded: boolean
  is_manual_override?: boolean
  calculated_earned?: number | null
  status?: GradebookAssessmentStatus | null
}

export interface GradebookStudentSummary {
  student_id: string
  student_email: string
  student_number: string | null
  student_first_name: string | null
  student_last_name: string | null
  assignments_earned: number | null
  assignments_possible: number | null
  assignments_percent: number | null
  tests_earned: number | null
  tests_possible: number | null
  tests_percent: number | null
  final_percent: number | null
  is_final_override?: boolean
  calculated_final_percent?: number | null
  assessment_scores?: GradebookAssessmentCell[]
}

export interface GradebookAssignmentDetail {
  assignment_id: string
  title: string
  due_at: string
  is_draft: boolean
  earned: number | null
  possible: number
  percent: number | null
  is_graded: boolean
  is_manual_override?: boolean
  calculated_earned?: number | null
}

export interface GradebookTestDetail {
  test_id: string
  title: string
  earned: number
  possible: number
  percent: number
  status: 'draft' | 'active' | 'closed' | null
  is_manual_override?: boolean
  calculated_earned?: number | null
}

export interface GradebookStudentDetail extends GradebookStudentSummary {
  assignments: GradebookAssignmentDetail[]
  tests: GradebookTestDetail[]
}

export interface GradebookClassAssignmentSummary {
  assignment_id: string
  title: string
  due_at: string
  is_draft: boolean
  possible: number
  graded_count: number
  average_percent: number | null
  median_percent: number | null
}

export interface GradebookClassTestSummary {
  test_id: string
  title: string
  status: 'draft' | 'active' | 'closed' | null
  possible: number
  scored_count: number
  average_percent: number | null
}

export interface GradebookClassSummary {
  total_students: number
  students_with_final: number
  average_final_percent: number | null
  assignments: GradebookClassAssignmentSummary[]
  tests: GradebookClassTestSummary[]
}

export type ReportCardTerm = 'midterm' | 'final'
