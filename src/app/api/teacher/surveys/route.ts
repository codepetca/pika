import { classworkListModeQuerySchema } from '@/lib/validations/classwork-list-mode'
import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth'
import { withErrorHandler } from '@/lib/api-handler'
import { assertTeacherCanMutateClassroom, assertTeacherOwnsClassroom, getClassroomStudentIds } from '@/lib/server/classrooms'
import { isMissingSurveysTableError } from '@/lib/server/surveys'
import { getServiceRoleClient } from '@/lib/supabase'
import { getFallbackAssessmentTitle } from '@/lib/assessment-titles'
import { loadChunkedRows } from '@/lib/server/query-chunks'
import { authorizeContextualClassworkCreationRequest } from '@/lib/server/contextual-classwork-creation-access'
import { createSurveyForOwner } from '@/lib/server/contextual-classwork-creation'
import { surveyCreateSchema } from '@/lib/validations/surveys'
import { contextualSurveyCreateSchema } from '@/lib/validations/classwork-authoring'
import { authorizeSharedSurveyActor, readContextualSurveyList } from '@/lib/server/contextual-surveys'

export const dynamic = 'force-dynamic'
export const revalidate = 0

type SurveyQuestionStatsRow = {
  survey_id: string
}

type SurveyResponseStatsRow = {
  survey_id: string
  student_id: string
}

const SURVEY_LIST_STATS_PAGE_SIZE = 1000

async function loadSurveyQuestionRows(
  supabase: any,
  surveyIds: string[]
): Promise<{ rows: SurveyQuestionStatsRow[]; error: any }> {
  return loadChunkedRows<SurveyQuestionStatsRow>({
    supabase,
    table: 'survey_questions',
    select: 'survey_id',
    filters: [{ column: 'survey_id', values: surveyIds }],
    pageSize: SURVEY_LIST_STATS_PAGE_SIZE,
  })
}

async function loadSurveyResponseRows(
  supabase: any,
  surveyIds: string[],
  studentIds: string[]
): Promise<{ rows: SurveyResponseStatsRow[]; error: any }> {
  return loadChunkedRows<SurveyResponseStatsRow>({
    supabase,
    table: 'survey_responses',
    select: 'survey_id, student_id',
    filters: [
      { column: 'survey_id', values: surveyIds },
      { column: 'student_id', values: studentIds },
    ],
    pageSize: SURVEY_LIST_STATS_PAGE_SIZE,
  })
}

async function getNextClassworkPosition(classroomId: string) {
  const supabase = getServiceRoleClient()
  const [lastAssignmentResult, lastMaterialResult, lastSurveyResult] = await Promise.all([
    supabase
      .from('assignments')
      .select('position')
      .eq('classroom_id', classroomId)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('classwork_materials')
      .select('position')
      .eq('classroom_id', classroomId)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('surveys')
      .select('position')
      .eq('classroom_id', classroomId)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (lastAssignmentResult.error) throw lastAssignmentResult.error
  if (lastMaterialResult.error && !String(lastMaterialResult.error.message || '').includes('classwork_materials')) {
    throw lastMaterialResult.error
  }
  if (lastSurveyResult.error && !isMissingSurveysTableError(lastSurveyResult.error)) {
    throw lastSurveyResult.error
  }

  const positions = [
    lastAssignmentResult.data?.position,
    lastMaterialResult.data?.position,
    lastSurveyResult.data?.position,
  ].filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

  return (positions.length > 0 ? Math.max(...positions) : -1) + 1
}

export const GET = withErrorHandler('GetTeacherSurveys', async (request) => {
  const shared = await authorizeSharedSurveyActor({ classroomAdmission: true })
  if (shared.mode === 'shared') {
    const params = new URL(request.url).searchParams
    const classroomId = params.get('classroom_id') || ''
    const mode = classworkListModeQuerySchema.safeParse({ summary: params.getAll('summary') })
    const summaryOnly = mode.success && mode.data.summary.length === 1
    const result = await readContextualSurveyList({
      actorId: shared.user.id, classroomId, permission: 'owner', ...(summaryOnly ? { summaryOnly: true } : {}),
    })
    if (!mode.success) throw mode.error
    return NextResponse.json(summaryOnly ? { ...result, summary_only: true } : result)
  }
  const user = await requireRole('teacher')
  const { searchParams } = new URL(request.url)
  const classroomId = searchParams.get('classroom_id')

  if (!classroomId) {
    return NextResponse.json({ error: 'classroom_id is required' }, { status: 400 })
  }

  const ownership = await assertTeacherOwnsClassroom(user.id, classroomId)
  if (!ownership.ok) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status })
  }

  const { summary } = classworkListModeQuerySchema.parse({ summary: searchParams.getAll('summary') })
  const supabase = getServiceRoleClient()
  const { data: surveys, error: surveysError } = await supabase
    .from('surveys')
    .select('*')
    .eq('classroom_id', classroomId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })

  if (surveysError) {
    if (isMissingSurveysTableError(surveysError)) {
      return NextResponse.json({ surveys: [], migration_required: true })
    }
    console.error('Error fetching surveys:', surveysError)
    return NextResponse.json({ error: 'Failed to fetch surveys' }, { status: 500 })
  }

  // Summary reads are owner-authorized above and intentionally omit roster and statistics.
  if (summary.length === 1) {
    return NextResponse.json({ surveys: surveys || [], summary_only: true })
  }

  const classroomStudentsResult = await getClassroomStudentIds(supabase, classroomId)
  if (classroomStudentsResult.error) {
    console.error('Error fetching classroom enrollments:', classroomStudentsResult.error)
    return NextResponse.json({ error: 'Failed to fetch classroom enrollments' }, { status: 500 })
  }

  const surveyIds = (surveys || []).map((survey) => survey.id)

  const questionCountMap: Record<string, number> = {}
  if (surveyIds.length > 0) {
    const { rows: questionRows, error: questionRowsError } = await loadSurveyQuestionRows(supabase, surveyIds)

    if (questionRowsError) {
      console.error('Error fetching survey question stats:', questionRowsError)
      return NextResponse.json({ error: 'Failed to fetch survey question stats' }, { status: 500 })
    }

    for (const row of questionRows || []) {
      questionCountMap[row.survey_id] = (questionCountMap[row.survey_id] || 0) + 1
    }
  }

  const respondentCountMap: Record<string, number> = {}
  if (surveyIds.length > 0 && classroomStudentsResult.studentIds.length > 0) {
    const {
      rows: responseRows,
      error: responseRowsError,
    } = await loadSurveyResponseRows(supabase, surveyIds, classroomStudentsResult.studentIds)

    if (responseRowsError) {
      console.error('Error fetching survey response stats:', responseRowsError)
      return NextResponse.json({ error: 'Failed to fetch survey response stats' }, { status: 500 })
    }

    const seen: Record<string, Set<string>> = {}
    for (const row of responseRows || []) {
      if (!classroomStudentsResult.studentIdSet.has(row.student_id)) continue
      if (!seen[row.survey_id]) seen[row.survey_id] = new Set()
      seen[row.survey_id].add(row.student_id)
    }
    for (const [surveyId, students] of Object.entries(seen)) {
      respondentCountMap[surveyId] = students.size
    }
  }

  return NextResponse.json({
    surveys: (surveys || []).map((survey) => ({
      ...survey,
      stats: {
        total_students: classroomStudentsResult.totalStudents,
        responded: respondentCountMap[survey.id] || 0,
        questions_count: questionCountMap[survey.id] || 0,
      },
    })),
  })
})

export const POST = withErrorHandler('PostTeacherSurvey', async (request) => {
  let bodyPromise: Promise<unknown> | null = null
  const resolveRawBody = () => {
    bodyPromise ??= request.json()
    return bodyPromise
  }
  const resolveClassroomId = async () => {
    const rawBody = await resolveRawBody()
    if (!rawBody || typeof rawBody !== 'object' || !('classroom_id' in rawBody)) return ''
    const classroomId = (rawBody as { classroom_id?: unknown }).classroom_id
    return typeof classroomId === 'string' ? classroomId : ''
  }
  const surveyAccess = await authorizeContextualClassworkCreationRequest(resolveClassroomId)
  const rawBody = await resolveRawBody()
  const body = surveyAccess.mode === 'contextual'
    ? contextualSurveyCreateSchema.parse(rawBody)
    : surveyCreateSchema.parse(rawBody)
  const { classroom_id, title, show_results = true, dynamic_responses = false } = body

  const cleanTitle = title?.trim() || getFallbackAssessmentTitle()

  const supabase = getServiceRoleClient()
  if (surveyAccess.mode === 'contextual') {
    const survey = await createSurveyForOwner({
      supabase,
      actorId: surveyAccess.user.id,
      classroomId: surveyAccess.classroomId,
      title: cleanTitle,
      showResults: show_results === true,
      dynamicResponses: dynamic_responses === true,
    })
    return NextResponse.json({ survey }, { status: 201 })
  }

  const ownership = await assertTeacherCanMutateClassroom(surveyAccess.user.id, classroom_id)
  if (!ownership.ok) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status })
  }

  let position = 0
  try {
    position = await getNextClassworkPosition(classroom_id)
  } catch (error) {
    console.error('Error fetching classwork position for survey:', error)
    return NextResponse.json({ error: 'Failed to create survey' }, { status: 500 })
  }

  const { data: survey, error } = await supabase
    .from('surveys')
    .insert({
      classroom_id,
      title: cleanTitle,
      show_results: show_results === true,
      dynamic_responses: dynamic_responses === true,
      created_by: surveyAccess.user.id,
      position,
    })
    .select()
    .single()

  if (error || !survey) {
    console.error('Error creating survey:', error)
    return NextResponse.json({ error: 'Failed to create survey' }, { status: 500 })
  }

  return NextResponse.json({ survey }, { status: 201 })
})
