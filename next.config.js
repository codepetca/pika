const { execSync } = require('child_process')

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: process.env.PIKA_E2E_FIXTURES === 'true' ? false : undefined,
  webpack(config, { isServer }) {
    // pdfnative also exports a Node-only stream-to-file helper. The browser
    // report generator never calls it, but webpack still resolves its import.
    if (!isServer) config.resolve.fallback = { ...config.resolve.fallback, fs: false }
    return config
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: require('./package.json').version,
    NEXT_PUBLIC_GIT_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA
      || (() => { try { return execSync('git rev-parse HEAD').toString().trim() } catch { return 'unknown' } })(),
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV || 'development',
  },
  transpilePackages: [
    '@tiptap/core',
    '@tiptap/react',
    '@tiptap/starter-kit',
    '@tiptap/extension-link',
    '@tiptap/extension-placeholder',
  ],
  async headers() {
    const permissionsPolicy = (camera) => ({
      key: 'Permissions-Policy',
      value: [
        'accelerometer=()',
        'browsing-topics=()',
        `camera=${camera}`,
        'display-capture=()',
        'encrypted-media=()',
        'fullscreen=(self)',
        'geolocation=()',
        'gyroscope=()',
        'magnetometer=()',
        'microphone=()',
        'payment=()',
        'usb=()',
      ].join(', '),
    })
    const headers = [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          permissionsPolicy('()'),
        ],
      },
    ]
    if (process.env.PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS?.trim()) {
      headers.push(
        { source: '/classrooms', headers: [permissionsPolicy('(self)')] },
        { source: '/classrooms/:classroomId([0-9a-fA-F-]{36})', headers: [permissionsPolicy('(self)')] },
        // Return links retain the result document and its in-memory confirmation.
        { source: '/attendance/check-in/:token([A-Za-z0-9_-]{80,768})', headers: [permissionsPolicy('(self)')] },
        { source: '/attendance/classroom/:token([A-Za-z0-9_-]{43})', headers: [permissionsPolicy('(self)')] },
        { source: '/attendance/room/:roomId([A-Za-z0-9]{16,64})', headers: [permissionsPolicy('(self)')] },
      )
    }
    if (process.env.PIKA_E2E_FIXTURES === 'true') {
      headers.push(
        { source: '/e2e-fixtures/mobile-attendance-scanner', headers: [permissionsPolicy('(self)')] },
        { source: '/e2e-fixtures/teacher-student-tables', headers: [permissionsPolicy('(self)')] },
      )
    }
    return headers
  },
}

module.exports = nextConfig
