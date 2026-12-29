import { z } from 'zod'

export const classroomDataPrivacyClassSchema = z.enum([
  'teacher_content',
  'student_identity',
  'student_work',
  'grades_and_feedback',
  'behavioral_telemetry',
  'external_reference',
  'operations',
])

export type ClassroomDataPrivacyClass = z.infer<typeof classroomDataPrivacyClassSchema>

export const gradexDispositionSchema = z.enum(['exclude', 'include_structured'])
export type GradexDisposition = z.infer<typeof gradexDispositionSchema>

const rootScopeSchema = z.object({
  kind: z.literal('root'),
}).strict()

const foreignKeyScopeSchema = z.object({
  kind: z.literal('foreign_key'),
  parent: z.string().min(1),
  column: z.string().min(1),
}).strict()

export const classroomResourceSchema = z.object({
  table: z.string().min(1),
  primary_key: z.array(z.string().min(1)).min(1),
  actor_columns: z.array(z.string().min(1)),
  scope: z.discriminatedUnion('kind', [rootScopeSchema, foreignKeyScopeSchema]),
  restore_after: z.array(z.string().min(1)),
  privacy: z.array(classroomDataPrivacyClassSchema).min(1),
  archive: z.literal('include'),
  gradex: gradexDispositionSchema,
}).strict()

export type ClassroomResource = z.infer<typeof classroomResourceSchema>

export const CLASSROOM_ACTOR_REFERENCE_COLUMNS = {
  announcement_reads: ['user_id'],
  announcements: ['created_by'],
  assessment_drafts: ['created_by', 'updated_by'],
  assignment_ai_grading_run_items: ['student_id'],
  assignment_ai_grading_runs: ['triggered_by'],
  assignment_docs: ['student_id'],
  assignment_feedback_entries: ['created_by', 'student_id'],
  assignment_repo_review_results: ['student_id'],
  assignment_repo_review_runs: ['triggered_by'],
  assignment_repo_targets: ['student_id'],
  assignment_repolight_runs: ['actor_id','student_id'],
  assignment_repolight_reports: ['student_id'],
  assignment_repolight_feedback_imports: ['actor_id','student_id'],
  assignment_submission_artifacts: ['student_id'],
  assignments: ['created_by'],
  classroom_enrollments: ['student_id'],
  classroom_guided_draft_provenance: ['created_by'],
  classroom_roster: ['removed_student_id'],
  classroom_retired_assessment_record_actors: ['actor_id'],
  classroom_resources: ['updated_by'],
  classrooms: ['teacher_id'],
  classwork_materials: ['created_by'],
  entries: ['student_id'],
  gradebook_score_overrides: ['student_id', 'created_by'],
  gradebook_items: ['created_by'],
  gradebook_item_scores: ['student_id'],
  report_card_rows: ['student_id'],
  report_cards: ['created_by'],
  survey_responses: ['student_id'],
  surveys: ['created_by'],
  test_ai_grading_run_items: ['student_id'],
  test_ai_grading_runs: ['triggered_by'],
  test_attempts: ['closed_for_grading_by', 'returned_by', 'student_id'],
  test_focus_events: ['student_id'],
  test_responses: ['graded_by', 'student_id'],
  test_student_availability: ['student_id', 'updated_by'],
  tests: ['created_by'],
} as const satisfies Record<string, readonly string[]>

// Provider-owned attendance state is deliberately not portable classroom data.
// Soft archive/restore retains it in place. Authoritative provider state blocks
// destructive purge pending a versioned Bara decommission/reseed protocol;
// bounded smoke-only evidence instead cascades with an authorized tenant delete.
// Keeping every live FK explicit prevents schema audit from misclassifying it.
export const ATTENDANCE_PROVIDER_OWNED_REFERENCES = [
  // Named schedules extend the existing provider-owned attendance policy.
  // Decommission drains both tables; classroom archives do not import them.
  {
    child_table: 'attendance_named_schedules',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_day_schedules',
    parent_table: 'class_days',
    child_columns: ['classroom_id', 'class_date'],
  },
  {
    child_table: 'attendance_day_schedules',
    parent_table: 'attendance_named_schedules',
    child_columns: ['classroom_id', 'schedule_id'],
  },
  {
    child_table: 'attendance_integration_smoke_runs',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_integration_smoke_runs',
    parent_table: 'users',
    child_columns: ['teacher_id'],
  },
  {
    child_table: 'attendance_integration_outbox',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_occurrence_mappings',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_participant_mappings',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_participant_mappings',
    parent_table: 'users',
    child_columns: ['student_id'],
  },
  {
    child_table: 'attendance_principal_mappings',
    parent_table: 'users',
    child_columns: ['user_id'],
  },
  {
    child_table: 'attendance_roster_mappings',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_window_policies',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_integration_inbox',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_session_projection',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_check_in_facts',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_check_in_facts',
    parent_table: 'users',
    child_columns: ['student_id'],
  },
  {
    child_table: 'attendance_record_projection',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_record_projection',
    parent_table: 'users',
    child_columns: ['student_id'],
  },
  {
    child_table: 'attendance_status_overrides',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_status_overrides',
    parent_table: 'users',
    child_columns: ['student_id'],
  },
  {
    child_table: 'attendance_status_override_events',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'attendance_status_override_events',
    parent_table: 'users',
    child_columns: ['student_id'],
  },
  {
    child_table: 'attendance_override_requests',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
] as const satisfies readonly ClassroomSchemaRelationship[]

// These references do not extend classroom-owned archive state. Their owning
// workflow either retains/blocks them explicitly or rebuilds/expires them under
// its own documented contract.
export const CLASSROOM_NON_OWNING_REFERENCES = [
  ...ATTENDANCE_PROVIDER_OWNED_REFERENCES,
  // Pika locator state, not portable teaching/student data. Soft archive retains
  // it but resolution rejects archived classrooms. Authorized classroom deletion
  // cascades the handle; restore/import must create a fresh poster, never revive it.
  {
    child_table: 'attendance_classroom_qr_handles',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  // Account-scoped retry ledger, not portable classroom content. Deleting a
  // classroom clears only the replay result pointer; deleting the account
  // removes its operation history.
  {
    child_table: 'classroom_creation_operations',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'classroom_creation_operations',
    parent_table: 'users',
    child_columns: ['subject_user_id'],
  },
  // Private teacher Follow up workflow state is not classroom-owned or portable:
  // exclude it from archives, imports, GradeX and Blueprints. Enrollment and
  // test deletion cascade these references. Drafts are teacher-scoped; their
  // enrollment ID array is cleaned by the enrollment removal trigger, not an FK.
  {
    child_table: 'teacher_follow_up_contacts',
    parent_table: 'classroom_enrollments',
    child_columns: ['enrollment_id'],
  },
  {
    child_table: 'teacher_follow_up_contacts',
    parent_table: 'users',
    child_columns: ['teacher_id'],
  },
  {
    child_table: 'teacher_follow_up_drafts',
    parent_table: 'users',
    child_columns: ['teacher_id'],
  },
  {
    child_table: 'teacher_follow_up_test_access',
    parent_table: 'classroom_enrollments',
    child_columns: ['enrollment_id'],
  },
  {
    child_table: 'teacher_follow_up_test_access',
    parent_table: 'tests',
    child_columns: ['test_id'],
  },
  {
    child_table: 'course_blueprint_change_proposals',
    parent_table: 'classrooms',
    child_columns: ['source_classroom_id'],
  },
  {
    child_table: 'course_blueprint_change_proposals',
    parent_table: 'classrooms',
    child_columns: ['target_classroom_id'],
  },
  {
    child_table: 'course_blueprint_editing_sessions',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'classroom_purge_fences',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'classroom_roster_student_bindings',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'classroom_roster_student_bindings',
    parent_table: 'classroom_roster',
    child_columns: ['roster_id'],
  },
  {
    child_table: 'student_purge_fences',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  // Trigger-rebuilt from restored source rows and managed object identities.
  // Source deletion removes references; classroom deletion cascades the ledger.
  {
    child_table: 'teacher_authoring_image_references',
    parent_table: 'classrooms',
    child_columns: ['classroom_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'assignment_docs',
    child_columns: ['assignment_doc_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'assignment_doc_history',
    child_columns: ['assignment_doc_history_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'tests',
    child_columns: ['test_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'course_blueprint_assessments',
    child_columns: ['course_blueprint_assessment_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'course_blueprint_versions',
    child_columns: ['course_blueprint_version_id'],
  },
  {
    child_table: 'managed_storage_json_references',
    parent_table: 'course_blueprint_change_proposals',
    child_columns: ['course_blueprint_change_proposal_id'],
  },
] as const satisfies readonly ClassroomSchemaRelationship[]

export const classroomResourceInventorySchema = z.array(classroomResourceSchema).min(1).superRefine(
  (resources, context) => {
    const resourcesByTable = new Map<string, ClassroomResource>()

    for (const [index, resource] of resources.entries()) {
      if (resourcesByTable.has(resource.table)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate classroom resource: ${resource.table}`,
          path: [index, 'table'],
        })
      }
      resourcesByTable.set(resource.table, resource)
    }

    const roots = resources.filter((resource) => resource.scope.kind === 'root')
    if (roots.length !== 1 || roots[0]?.table !== 'classrooms') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'The classroom resource graph must have classrooms as its only root',
      })
    }

    for (const [index, resource] of resources.entries()) {
      const dependencies = new Set(resource.restore_after)
      if (dependencies.size !== resource.restore_after.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate restore dependency for ${resource.table}`,
          path: [index, 'restore_after'],
        })
      }
      if (resource.scope.kind === 'root' && dependencies.size > 0) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'The root resource cannot have restore dependencies',
          path: [index, 'restore_after'],
        })
      }
      if (
        resource.scope.kind === 'foreign_key' &&
        !dependencies.has(resource.scope.parent)
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Selection parent ${resource.scope.parent} must be a restore dependency`,
          path: [index, 'restore_after'],
        })
      }
      for (const dependency of dependencies) {
        if (!resourcesByTable.has(dependency)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Missing restore dependency: ${dependency}`,
            path: [index, 'restore_after'],
          })
        }
      }
    }

    const visiting = new Set<string>()
    const visited = new Set<string>()
    function visit(table: string) {
      if (visited.has(table)) return
      if (visiting.has(table)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Cycle in classroom resource graph at ${table}`,
        })
        return
      }

      const current = resourcesByTable.get(table)
      if (!current) return
      visiting.add(table)
      for (const dependency of current.restore_after) {
        if (resourcesByTable.has(dependency)) {
          if (visiting.has(dependency)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Cycle in classroom resource graph at ${dependency}`,
            })
          } else {
            visit(dependency)
          }
        }
      }
      visiting.delete(table)
      visited.add(table)
    }

    for (const resource of resources) {
      visit(resource.table)
    }
  },
)

function resource<const Table extends string>(
  table: Table,
  parent: string | null,
  column: string | null,
  privacy: ClassroomDataPrivacyClass[],
  gradex: GradexDisposition = 'exclude',
  additionalRestoreDependencies: string[] = [],
  primaryKey: string[] = ['id'],
): ClassroomResource & { table: Table } {
  const actorColumns = CLASSROOM_ACTOR_REFERENCE_COLUMNS[
    table as keyof typeof CLASSROOM_ACTOR_REFERENCE_COLUMNS
  ] || []
  return {
    table,
    primary_key: primaryKey,
    actor_columns: [...actorColumns],
    scope: parent && column
      ? { kind: 'foreign_key', parent, column }
      : { kind: 'root' },
    restore_after: parent
      ? [parent, ...additionalRestoreDependencies]
      : [],
    privacy,
    archive: 'include',
    gradex,
  }
}

export const CLASSROOM_RELATIONAL_RESOURCES = [
  resource('classrooms', null, null, ['teacher_content', 'operations']),
  resource('announcements', 'classrooms', 'classroom_id', ['teacher_content']),
  resource('announcement_reads', 'announcements', 'announcement_id', ['student_identity', 'operations']),
  resource('assessment_drafts', 'classrooms', 'classroom_id', ['teacher_content', 'operations']),
  resource('gradebook_categories', 'classrooms', 'classroom_id', ['teacher_content', 'grades_and_feedback']),
  resource('assignments', 'classrooms', 'classroom_id', ['teacher_content'], 'include_structured', ['gradebook_categories']),
  resource('assignment_ai_grading_runs', 'assignments', 'assignment_id', ['grades_and_feedback', 'operations'], 'include_structured'),
  resource('assignment_ai_grading_run_items', 'assignment_ai_grading_runs', 'run_id', ['student_identity', 'grades_and_feedback', 'operations'], 'include_structured', ['assignment_docs', 'assignments']),
  resource('assignment_docs', 'assignments', 'assignment_id', ['student_identity', 'student_work', 'grades_and_feedback'], 'include_structured'),
  resource('assignment_doc_history', 'assignment_docs', 'assignment_doc_id', ['student_work', 'operations']),
  resource('assignment_feedback_entries', 'assignments', 'assignment_id', ['student_identity', 'grades_and_feedback'], 'include_structured'),
  resource('assignment_repo_review_runs', 'assignments', 'assignment_id', ['grades_and_feedback', 'operations'], 'include_structured'),
  resource('assignment_repo_review_results', 'assignment_repo_review_runs', 'run_id', ['student_identity', 'grades_and_feedback', 'operations'], 'include_structured', ['assignments']),
  resource('assignment_repo_targets', 'assignments', 'assignment_id', ['student_identity', 'external_reference']),
  resource('assignment_submission_requirements', 'assignments', 'assignment_id', ['teacher_content'], 'include_structured'),
  resource('assignment_submission_artifacts', 'assignment_docs', 'assignment_doc_id', ['student_identity', 'student_work', 'external_reference'], 'exclude', ['assignment_submission_requirements']),
  resource('class_days', 'classrooms', 'classroom_id', ['teacher_content', 'operations']),
  resource('classroom_enrollments', 'classrooms', 'classroom_id', ['student_identity']),
  resource('classroom_guided_draft_provenance', 'classrooms', 'classroom_id', ['teacher_content'], 'exclude', ['assignments', 'tests']),
  resource('gradebook_score_overrides', 'classrooms', 'classroom_id', ['student_identity', 'grades_and_feedback'], 'exclude', ['classroom_enrollments']),
  resource('gradebook_items', 'classrooms', 'classroom_id', ['teacher_content', 'grades_and_feedback'], 'exclude', ['gradebook_categories']),
  resource('gradebook_item_scores', 'classrooms', 'classroom_id', ['student_identity', 'grades_and_feedback'], 'exclude', ['classroom_enrollments', 'gradebook_items']),
  resource('classroom_resources', 'classrooms', 'classroom_id', ['teacher_content']),
  resource('classroom_roster', 'classrooms', 'classroom_id', ['student_identity']),
  resource('classwork_materials', 'classrooms', 'classroom_id', ['teacher_content']),
  resource('entries', 'classrooms', 'classroom_id', ['student_identity', 'student_work']),
  resource('gradebook_settings', 'classrooms', 'classroom_id', ['teacher_content', 'grades_and_feedback'], 'exclude', [], ['classroom_id']),
  resource('lesson_plans', 'classrooms', 'classroom_id', ['teacher_content']),
  resource('log_summaries', 'classrooms', 'classroom_id', ['student_work', 'operations']),
  resource('report_cards', 'classrooms', 'classroom_id', ['teacher_content', 'grades_and_feedback']),
  resource('report_card_rows', 'report_cards', 'report_card_id', ['student_identity', 'grades_and_feedback']),
  resource('surveys', 'classrooms', 'classroom_id', ['teacher_content']),
  resource('survey_questions', 'surveys', 'survey_id', ['teacher_content']),
  resource('survey_responses', 'surveys', 'survey_id', ['student_identity', 'student_work'], 'exclude', ['survey_questions']),
  resource('tests', 'classrooms', 'classroom_id', ['teacher_content'], 'include_structured', ['gradebook_categories']),
  resource('test_ai_grading_runs', 'tests', 'test_id', ['grades_and_feedback', 'operations'], 'include_structured'),
  resource('test_ai_grading_run_items', 'test_ai_grading_runs', 'run_id', ['student_identity', 'grades_and_feedback', 'operations'], 'include_structured', ['test_questions', 'test_responses', 'tests']),
  resource('test_attempts', 'tests', 'test_id', ['student_identity', 'student_work', 'grades_and_feedback', 'operations']),
  resource('test_attempt_history', 'test_attempts', 'test_attempt_id', ['student_identity', 'student_work', 'grades_and_feedback', 'operations']),
  resource('test_focus_events', 'tests', 'test_id', ['student_identity', 'behavioral_telemetry']),
  resource('test_questions', 'tests', 'test_id', ['teacher_content'], 'include_structured'),
  resource('test_responses', 'tests', 'test_id', ['student_identity', 'student_work', 'grades_and_feedback'], 'include_structured', ['test_questions']),
  resource('test_student_availability', 'tests', 'test_id', ['student_identity', 'operations']),
  resource('classroom_retired_assessment_records', 'classrooms', 'classroom_id', ['teacher_content', 'student_identity', 'student_work', 'grades_and_feedback', 'operations']),
  resource('classroom_retired_assessment_record_actors', 'classroom_retired_assessment_records', 'record_id', ['student_identity']),
  resource('assignment_repolight_runs','assignments','assignment_id',['student_identity','external_reference','operations'],'exclude',['classrooms']),
  resource('assignment_repolight_reports','assignment_repolight_runs','run_id',['student_identity','external_reference','operations'],'exclude',['assignments'],['run_id']),
  resource('assignment_repolight_feedback_imports','assignment_repolight_runs','run_id',['student_identity','grades_and_feedback','operations'],'exclude',['assignments']),
] as const satisfies readonly ClassroomResource[]

export type ClassroomResourceTable = (typeof CLASSROOM_RELATIONAL_RESOURCES)[number]['table']

classroomResourceInventorySchema.parse(CLASSROOM_RELATIONAL_RESOURCES)

// Classroom-owned state that must be purged but is intentionally excluded
// from the portable archive format. Every entry requires a structural FK to
// its parent; migration 118 makes this relationship cascading.
export const CLASSROOM_PURGE_ONLY_RELATIONAL_RESOURCES = [
  {
    table: 'assignment_doc_save_operations',
    primary_key: ['id'],
    scope: {
      kind: 'foreign_key',
      parent: 'assignment_docs',
      column: 'assignment_doc_id',
    },
    privacy: ['student_work', 'operations'],
  },
  {
    table: 'lesson_plan_mutation_heads',
    primary_key: ['classroom_id', 'date', 'client_id'],
    scope: {
      kind: 'foreign_key',
      parent: 'classrooms',
      column: 'classroom_id',
    },
    privacy: ['operations'],
  },
] as const satisfies readonly {
  table: string
  primary_key: readonly string[]
  scope: {
    kind: 'foreign_key'
    parent: string
    column: string
  }
  privacy: readonly ClassroomDataPrivacyClass[]
}[]

export const GRADEX_RESOURCE_TABLES = CLASSROOM_RELATIONAL_RESOURCES
  .filter((resource) => resource.gradex === 'include_structured')
  .map((resource) => resource.table)
  .sort()

export type ClassroomSchemaRelationship = {
  child_table: string
  parent_table: string
  child_columns: string[]
}

export type ClassroomSchemaPrimaryKey = {
  table_name: string
  columns: string[]
}

export type ClassroomResourceSchemaAudit = {
  ok: boolean
  untracked_tables: string[]
  stale_tables: string[]
  missing_restore_dependencies: string[]
  invalid_selection_scopes: string[]
  invalid_primary_keys: string[]
  untracked_actor_references: string[]
  stale_actor_references: string[]
  stale_non_owning_references: string[]
}

export function auditClassroomResourceSchema(
  relationships: ClassroomSchemaRelationship[],
  primaryKeys: ClassroomSchemaPrimaryKey[],
  includeGradebookOverrides = true,
  includeGradebookItems = true,
  includeRemovedRosterActor = true,
  includeGuidedDraftProvenance = primaryKeys.some((primaryKey) =>
    primaryKey.table_name === 'classroom_guided_draft_provenance'),
): ClassroomResourceSchemaAudit {
  const relationalResources = CLASSROOM_RELATIONAL_RESOURCES.filter((resource) =>
    (resource.table !== 'gradebook_score_overrides' || includeGradebookOverrides)
    && (!['gradebook_items', 'gradebook_item_scores'].includes(resource.table) || includeGradebookItems)
    && (resource.table !== 'classroom_guided_draft_provenance' || includeGuidedDraftProvenance),
  )
  const nonOwningReferenceKeys = new Set(
    CLASSROOM_NON_OWNING_REFERENCES.flatMap((relationship) =>
      relationship.child_columns.map((column) =>
        `${relationship.child_table}.${column}->${relationship.parent_table}`
      )
    )
  )
  const relationshipIsNonOwning = (relationship: ClassroomSchemaRelationship) =>
    relationship.child_columns.length > 0 &&
    relationship.child_columns.every((column) =>
      nonOwningReferenceKeys.has(
        `${relationship.child_table}.${column}->${relationship.parent_table}`
      )
    )
  const descendants = new Set(['classrooms'])
  let changed = true

  while (changed) {
    changed = false
    for (const relationship of relationships) {
      if (
        !relationshipIsNonOwning(relationship) &&
        descendants.has(relationship.parent_table) &&
        !descendants.has(relationship.child_table)
      ) {
        descendants.add(relationship.child_table)
        changed = true
      }
    }
  }

  const resourcesByTable = new Map<string, ClassroomResource>(
    relationalResources.map((item) => [item.table, item]),
  )
  const purgeOnlyResourcesByTable = new Map(
    CLASSROOM_PURGE_ONLY_RELATIONAL_RESOURCES.map((item) => [item.table, item]),
  )
  const purgeOnlyTables = new Set<string>(purgeOnlyResourcesByTable.keys())
  const contractTables = new Set<string>([
    ...resourcesByTable.keys(),
    ...purgeOnlyResourcesByTable.keys(),
  ])
  const untrackedTables = Array.from(descendants)
    .filter((table) => !contractTables.has(table))
    .sort()
  // Portable archive resources are always required. Purge-only resources are
  // accepted and validated once their ownership FK is deployed, but must not
  // break archive inventory during the migration-before-code rollout window.
  const staleTables = Array.from(resourcesByTable.keys())
    .filter((table) => !descendants.has(table))
    .sort()
  const missingRestoreDependencies: string[] = []

  for (const relationship of relationships) {
    if (
      relationship.child_table === 'classrooms' ||
      relationship.child_table === relationship.parent_table ||
      !descendants.has(relationship.child_table) ||
      !descendants.has(relationship.parent_table)
    ) {
      continue
    }

    const resource = resourcesByTable.get(relationship.child_table)
    if (resource && !resource.restore_after.includes(relationship.parent_table)) {
      missingRestoreDependencies.push(
        `${relationship.child_table}->${relationship.parent_table}`,
      )
    }
  }

  const invalidSelectionScopes = relationalResources.flatMap((resource) => {
    const scope = resource.scope
    if (scope.kind === 'root') return []

    const relationship = relationships.find((candidate) =>
      candidate.child_table === resource.table &&
      candidate.parent_table === scope.parent &&
      candidate.child_columns.includes(scope.column),
    )

    return relationship
      ? []
      : [`${resource.table}.${scope.column}->${scope.parent}`]
  })
  invalidSelectionScopes.push(
    ...CLASSROOM_PURGE_ONLY_RELATIONAL_RESOURCES.flatMap((resource) => {
      // Purge-only descendants are introduced by their deletion migration and
      // are deliberately optional for archive inventory during staged rollout.
      // Once the FK makes one a classroom descendant, validate it strictly.
      if (!descendants.has(resource.table)) return []
      const relationship = relationships.find((candidate) =>
        candidate.child_table === resource.table &&
        candidate.parent_table === resource.scope.parent &&
        candidate.child_columns.includes(resource.scope.column),
      )
      return relationship
        ? []
        : [`${resource.table}.${resource.scope.column}->${resource.scope.parent}`]
    }),
  )
  const primaryKeysByTable = new Map(
    primaryKeys.map((primaryKey) => [primaryKey.table_name, primaryKey.columns]),
  )
  const invalidPrimaryKeys = [
    ...relationalResources,
    ...CLASSROOM_PURGE_ONLY_RELATIONAL_RESOURCES,
  ].flatMap((resource) => {
    if (purgeOnlyTables.has(resource.table) && !descendants.has(resource.table)) {
      return []
    }
    const actual = primaryKeysByTable.get(resource.table)
    return actual &&
      actual.length === resource.primary_key.length &&
      actual.every((column, index) => column === resource.primary_key[index])
      ? []
      : [`${resource.table}: expected (${resource.primary_key.join(',')}) got (${actual?.join(',') || 'none'})`]
  })
  const actualActorReferences = new Set(
    relationships
      .filter((relationship) =>
        relationship.parent_table === 'users' && contractTables.has(relationship.child_table),
      )
      .flatMap((relationship) =>
        relationship.child_columns.map((column) => `${relationship.child_table}.${column}`),
      ),
  )
  const expectedActorReferences = new Set(
    relationalResources.flatMap((resource) =>
      resource.actor_columns
        .filter((column) => includeRemovedRosterActor || resource.table !== 'classroom_roster' || column !== 'removed_student_id')
        .map((column) => `${resource.table}.${column}`),
    ),
  )
  const untrackedActorReferences = [...actualActorReferences]
    .filter((reference) => !expectedActorReferences.has(reference))
    .sort()
  const staleActorReferences = [...expectedActorReferences]
    .filter((reference) => !actualActorReferences.has(reference))
    .sort()
  const actualRelationshipKeys = new Set(
    relationships.flatMap((relationship) =>
      relationship.child_columns.map((column) =>
        `${relationship.child_table}.${column}->${relationship.parent_table}`
      )
    )
  )
  const staleNonOwningReferences = [...nonOwningReferenceKeys]
    .filter((reference) => !actualRelationshipKeys.has(reference))
    .sort()

  const uniqueMissingDependencies = Array.from(new Set(missingRestoreDependencies)).sort()
  return {
    ok:
      untrackedTables.length === 0 &&
      staleTables.length === 0 &&
      uniqueMissingDependencies.length === 0 &&
      invalidSelectionScopes.length === 0 &&
      invalidPrimaryKeys.length === 0 &&
      untrackedActorReferences.length === 0 &&
      staleActorReferences.length === 0 &&
      staleNonOwningReferences.length === 0,
    untracked_tables: untrackedTables,
    stale_tables: staleTables,
    missing_restore_dependencies: uniqueMissingDependencies,
    invalid_selection_scopes: invalidSelectionScopes.sort(),
    invalid_primary_keys: invalidPrimaryKeys.sort(),
    untracked_actor_references: untrackedActorReferences,
    stale_actor_references: staleActorReferences,
    stale_non_owning_references: staleNonOwningReferences,
  }
}

export function getClassroomResourceOrder(
  direction: 'export' | 'restore' | 'purge',
): ClassroomResourceTable[] {
  const ordered: ClassroomResourceTable[] = []
  const remaining = new Map(
    CLASSROOM_RELATIONAL_RESOURCES.map((item) => [item.table, item]),
  )

  while (remaining.size > 0) {
    const restored = new Set<string>(ordered)
    const ready = Array.from(remaining.values()).filter((item) =>
      item.restore_after.every((dependency) => restored.has(dependency)),
    )

    if (ready.length === 0) {
      throw new Error('Classroom resource graph cannot be ordered')
    }

    for (const item of ready) {
      ordered.push(item.table)
      remaining.delete(item.table)
    }
  }

  return direction === 'purge' ? ordered.reverse() : ordered
}
