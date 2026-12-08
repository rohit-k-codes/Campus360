export function stripHeaderCrlf(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function assertHttpsUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// URLs are permitted in emails');
  }
  return parsed.toString();
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const FOOTER_TEXT =
  '\n\n---\nCampus360 Placement Readiness Platform (Stateless Session)\nTo stop receiving optional reminders, simply skip requesting emails or reply to your campus placement cell.';

const FOOTER_HTML =
  '<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/><p style="font-size:12px;color:#64748b">Campus360 Placement Readiness Platform (Stateless Session). Reply to this message to reach the campus placement cell, or refrain from requesting notifications to opt out.</p>';

function wrapHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;color:#0f172a;max-width:600px;margin:0 auto;padding:24px;line-height:1.5">
  <h2 style="color:#1e3a8a;margin-top:0">${escapeHtml(title)}</h2>
  ${bodyHtml}
  ${FOOTER_HTML}
</body>
</html>`;
}

export function renderOtpEmail(otp: string, expiresMinutes: number): RenderedEmail {
  const safeOtp = escapeHtml(otp);
  const subject = stripHeaderCrlf('Your Campus360 Verification Code');
  const text = `Your Campus360 one-time verification code is: ${otp}\n\nThis code expires in ${expiresMinutes} minutes. Never share this code with anyone.${FOOTER_TEXT}`;
  const html = wrapHtml(
    'Campus360 Verification Code',
    `<p>Use the one-time code below to sign in to Campus360:</p>
     <p style="font-size:28px;font-weight:700;letter-spacing:4px;color:#1d4ed8;background:#eff6ff;padding:12px 16px;border-radius:8px;display:inline-block">${safeOtp}</p>
     <p>This code expires in <strong>${expiresMinutes} minutes</strong>.</p>`,
  );
  return { subject, text, html };
}

export function renderWelcomeEmail(role: 'student' | 'officer'): RenderedEmail {
  const subject = stripHeaderCrlf('Welcome to Campus360!');
  const steps =
    role === 'officer'
      ? [
          'Review the anonymized Cohort Analytics dashboard.',
          'Upload a cohort CSV or explore the seeded demo cohort.',
          'Send placement drive announcements and interview invites.',
        ]
      : [
          'Paste your resume text to extract and normalize your skills.',
          'Compare your readiness across 10 placement roles.',
          'Follow your prerequisite-ordered weekly roadmap and adaptive quizzes.',
        ];

  const text = `Welcome to Campus360!\n\nRecommended onboarding steps:\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}${FOOTER_TEXT}`;
  const html = wrapHtml(
    'Welcome to Campus360!',
    `<p>Your stateless campus session is ready. Here is how to get started:</p>
     <ol>${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`,
  );
  return { subject, text, html };
}

export function renderWeeklyReportEmail(params: {
  roleTitle: string;
  readinessScore: number;
  completedSkills: readonly string[];
  missingSkills: readonly string[];
  quizzesTaken: number;
  quizAccuracyPct: number;
  roadmapProgressPct: number;
}): RenderedEmail {
  const subject = stripHeaderCrlf(`Campus360 Progress Report: ${params.roleTitle}`);
  const completedList = params.completedSkills.join(', ') || 'None yet';
  const missingList =
    params.missingSkills.slice(0, 8).join(', ') || 'None — target skills complete!';

  const text =
    [
      `Target Role: ${params.roleTitle}`,
      `Readiness Score: ${params.readinessScore}%`,
      `Roadmap Progress: ${params.roadmapProgressPct}%`,
      `Quizzes Taken: ${params.quizzesTaken} (Accuracy: ${params.quizAccuracyPct}%)`,
      `Completed Skills: ${completedList}`,
      `Top Remaining Gaps: ${missingList}`,
    ].join('\n') + FOOTER_TEXT;

  const html = wrapHtml(
    `Progress Report — ${params.roleTitle}`,
    `<ul>
       <li><strong>Readiness Score:</strong> ${params.readinessScore}%</li>
       <li><strong>Roadmap Progress:</strong> ${params.roadmapProgressPct}%</li>
       <li><strong>Quizzes Taken:</strong> ${params.quizzesTaken} (${params.quizAccuracyPct}% accuracy)</li>
       <li><strong>Completed Skills:</strong> ${escapeHtml(completedList)}</li>
       <li><strong>Top Remaining Gaps:</strong> ${escapeHtml(missingList)}</li>
     </ul>`,
  );

  return { subject, text, html };
}

export function renderPrepReminderEmail(params: {
  roleTitle: string;
  milestoneTitle: string;
  pendingTasks: readonly string[];
  reminderIso: string;
}): RenderedEmail {
  const subject = stripHeaderCrlf(`Study Reminder: ${params.milestoneTitle}`);
  const text =
    [
      `Preparation reminder for ${params.roleTitle}`,
      `Milestone: ${params.milestoneTitle}`,
      `Scheduled: ${params.reminderIso}`,
      '',
      'Pending tasks:',
      ...params.pendingTasks.map((t) => `- ${t}`),
      '',
      'An .ics calendar invite is attached.',
    ].join('\n') + FOOTER_TEXT;

  const html = wrapHtml(
    `Study Reminder: ${params.milestoneTitle}`,
    `<p><strong>Target Role:</strong> ${escapeHtml(params.roleTitle)}<br/>
     <strong>Scheduled:</strong> ${escapeHtml(params.reminderIso)}</p>
     <ul>${params.pendingTasks.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
     <p>Open the attached <code>.ics</code> file to add this session to your calendar.</p>`,
  );

  return { subject, text, html };
}

export function renderAchievementEmail(params: {
  achievementTitle: string;
  achievementDescription: string;
  roleTitle: string;
}): RenderedEmail {
  const subject = stripHeaderCrlf(`Achievement Unlocked: ${params.achievementTitle}`);
  const text = `${params.achievementTitle}\n${params.achievementDescription}\nTarget Role: ${params.roleTitle}${FOOTER_TEXT}`;
  const html = wrapHtml(
    `Achievement Unlocked: ${params.achievementTitle}`,
    `<p>${escapeHtml(params.achievementDescription)}</p>
     <p><strong>Target Role:</strong> ${escapeHtml(params.roleTitle)}</p>`,
  );
  return { subject, text, html };
}

export function renderPlacementAnnouncementEmail(params: {
  company: string;
  roleTitle: string;
  eligibility: string;
  deadline: string;
  applyUrl: string;
  notes: string;
}): RenderedEmail {
  const safeUrl = assertHttpsUrl(params.applyUrl);
  const subject = stripHeaderCrlf(`Placement Drive: ${params.company} — ${params.roleTitle}`);
  const text =
    [
      `Company: ${params.company}`,
      `Role: ${params.roleTitle}`,
      `Eligibility: ${params.eligibility}`,
      `Deadline: ${params.deadline}`,
      `Apply (HTTPS): ${safeUrl}`,
      params.notes ? `Notes: ${params.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n') + FOOTER_TEXT;

  const html = wrapHtml(
    `Placement Drive: ${params.company}`,
    `<p><strong>Role:</strong> ${escapeHtml(params.roleTitle)}<br/>
     <strong>Eligibility:</strong> ${escapeHtml(params.eligibility)}<br/>
     <strong>Deadline:</strong> ${escapeHtml(params.deadline)}</p>
     ${params.notes ? `<p>${escapeHtml(params.notes)}</p>` : ''}
     <p><a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Apply Now</a></p>`,
  );

  return { subject, text, html };
}

export function renderInterviewNotificationEmail(params: {
  company: string;
  roundName: string;
  interviewIso: string;
  locationOrLink: string;
  instructions: string;
}): RenderedEmail {
  const subject = stripHeaderCrlf(`Interview Schedule: ${params.company} (${params.roundName})`);
  const text =
    [
      `Company: ${params.company}`,
      `Round: ${params.roundName}`,
      `Date & Time (UTC): ${params.interviewIso}`,
      `Location / Link: ${params.locationOrLink}`,
      params.instructions ? `Instructions: ${params.instructions}` : '',
      '',
      'An .ics calendar invite is attached.',
    ]
      .filter(Boolean)
      .join('\n') + FOOTER_TEXT;

  const html = wrapHtml(
    `Interview: ${params.company} — ${params.roundName}`,
    `<p><strong>Date & Time (UTC):</strong> ${escapeHtml(params.interviewIso)}<br/>
     <strong>Location / Link:</strong> ${escapeHtml(params.locationOrLink)}</p>
     ${params.instructions ? `<p><strong>Instructions:</strong> ${escapeHtml(params.instructions)}</p>` : ''}
     <p>A calendar invite (<code>.ics</code>) is attached.</p>`,
  );

  return { subject, text, html };
}
