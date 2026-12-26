import { sortAnnouncementsNewestFirst } from '@/lib/announcements'
import { findNextInlineToken, limitedMarkdownToPlainText } from '@/lib/limited-markdown'
import type { Announcement } from '@/types'

export function groupTeacherAnnouncements(announcements: Announcement[], now: number) {
  const drafts: Announcement[] = []
  const scheduled: Announcement[] = []
  const posted: Announcement[] = []
  for (const item of announcements) {
    if (item.is_draft) drafts.push(item)
    else if (item.scheduled_for && Date.parse(item.scheduled_for) > now) scheduled.push(item)
    else posted.push(item)
  }
  scheduled.sort((a, b) => Date.parse(a.scheduled_for!) - Date.parse(b.scheduled_for!))
  return {
    pending: [...sortAnnouncementsNewestFirst(drafts), ...scheduled],
    nextRelease: scheduled[0]?.scheduled_for,
    posted: sortAnnouncementsNewestFirst(posted),
  }
}

// Keep interactive links and images in the full message, outside the disclosure button.
export function announcementPreview(content: string) {
  let rest = limitedMarkdownToPlainText(content)
  let preview = ''
  while (rest) {
    const token = findNextInlineToken(rest)
    if (!token) break
    preview += rest.slice(0, token.index) + (token.match[1] || 'Image')
    rest = rest.slice(token.index + token.match[0].length)
  }
  return (preview + rest).replace(/\s+/g, ' ').trim() || 'Announcement'
}
