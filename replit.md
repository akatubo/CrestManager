# CowrisProManager

## Overview

CowrisProManager is a full-stack property management application built with React/TypeScript frontend and Express.js backend. Developed by Cowris Technologies Limited, the system supports multiple user roles including property managers, tenants, maintenance staff, and landlords, providing comprehensive property and tenant management capabilities.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

The application follows a monorepo structure with clear separation between client and server code:

- **Frontend**: React with TypeScript using Vite as the build tool
- **Backend**: Express.js with TypeScript
- **Database**: PostgreSQL with Drizzle ORM
- **Authentication**: Passport.js with session-based authentication
- **UI Framework**: Tailwind CSS with shadcn/ui components
- **State Management**: TanStack Query for server state management

## Key Components

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Build Tool**: Vite with custom configuration for development
- **Routing**: wouter for client-side routing
- **UI Library**: shadcn/ui components built on Radix UI primitives
- **Styling**: Tailwind CSS. Colours are tokens in `client/src/index.css` and `tailwind.config.ts`: brand teal for main actions and the current page only, green paid/resolved, amber due/pending, red overdue/urgent, grey empty. Always with a label or icon
- **Shared pieces**: `client/src/components/app/` (page sections, panels, confirmations, money boxes, loading/empty/error states, tables that become rows on phones). Use `Confirm` or `useAsk` before money moves or something is undone
- **Dates, money and phones**: `client/src/lib/format.ts` (₦1,250,000, 14 Mar 2027, +234 803 000 0012). Do not format them in pages
- **Navigation**: `client/src/components/layout/navigation.ts` lists the menu; `app-shell.tsx` shows a sidebar from 1024px and a bottom bar below that
- **Forms**: `Field` shows the label, hint and error together; the server validates with Zod
- **HTTP Client**: Custom fetch wrapper with TanStack Query

### Backend Architecture
- **Runtime**: Node.js with TypeScript
- **Framework**: Express.js with middleware for logging and error handling
- **Authentication**: Passport.js with local strategy using bcrypt for password hashing
- **Session Management**: Express sessions with PostgreSQL store
- **File Upload**: Multer for handling image uploads with size and type validation

### Database Schema
The system uses PostgreSQL with the following main entities:
- **Users**: Multi-role user system (property_manager, tenant, maintenance_staff, landlord)
- **Properties**: Property management with location data and ownership tracking
- **Units**: Individual rental units within properties
- **Maintenance Requests**: Work order system with priority levels and status tracking
- **Payments**: Rent payment tracking with Stripe integration
- **Messages**: Communication system between users
- **Notifications**: Real-time notification system

### Role-Based Access Control
The application implements comprehensive role-based access:
- **Property Managers**: Full property and tenant management
- **Landlords**: Property ownership and financial oversight
- **Tenants**: Rent payments, maintenance requests, communication
- **Maintenance Staff**: Work order management and completion tracking

## Data Flow

1. **Authentication Flow**: Users authenticate via Passport.js with session persistence
2. **API Requests**: Frontend makes authenticated requests through custom API client
3. **Database Operations**: Drizzle ORM handles all database interactions with type safety
4. **State Management**: TanStack Query manages server state with automatic caching and invalidation
5. **Real-time Updates**: Optimistic updates with query invalidation for immediate UI feedback

## External Dependencies

### Core Dependencies
- **Database**: Neon PostgreSQL serverless database
- **Payment Processing**: Stripe integration for rent payments
- **File Storage**: Local file system with multer (uploads directory)
- **UI Components**: Radix UI primitives for accessible components

### Development Tools
- **TypeScript**: Full type safety across the stack
- **Drizzle Kit**: Database migration and schema management
- **ESBuild**: Production bundling for server code
- **PostCSS**: CSS processing with Tailwind

## Deployment Strategy

### Build Process
1. **Frontend Build**: Vite builds React app to `dist/public`
2. **Backend Build**: ESBuild bundles server code to `dist/index.js`
3. **Database Migration**: `npm run db:migrate` applies `migrations/*.sql` in order, once each. Run it before deploying new code. It is safe on databases whose earlier migrations were applied by hand

### Environment Configuration
- **Development**: Uses Vite dev server with HMR and development middleware
- **Production**: Serves static files from Express with optimized builds
- **Database**: Requires `DATABASE_URL` environment variable for Neon connection
- **Sessions**: Requires `SESSION_SECRET` for secure session management
- **Email**: `RESEND_API_KEY` and `EMAIL_FROM` (e.g. `CrestManager <no-reply@mail.example.com>`, on a domain verified in Resend) are needed for invites and password resets. Leave click tracking off for that domain
- **Links in emails**: `APP_URL` (e.g. `https://app.example.com`) is needed for password reset and applicant links; on Vercel it defaults to the production domain
- **Phone notifications**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (create both once with `npx web-push generate-vapid-keys` and keep them; changing them turns notifications off on every phone) and `VAPID_SUBJECT` (a `mailto:` or `https:` contact, defaults to `APP_URL`). Without them, notifications only appear inside the app
- **Rent reminders**: `CRON_SECRET` (a long random value). Vercel calls `GET /api/cron/rent-reminders` daily at 9am Lagos time with it; on other hosts, call it once a day with `Authorization: Bearer <CRON_SECRET>`
- **Applicant ID checks**: `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID` and `DIDIT_WEBHOOK_SECRET`, from a Didit account (webhook address: `<APP_URL>/api/didit/webhook`). Without the first two, applicants upload their ID and a selfie, and someone checks them by hand. **Never use a test-mode key in production**: test mode passes people on a made-up identity
- **Health check**: `GET /api/health` returns 200 when the API can reach the database

### Integration Test Database
- Configure the release environment secret `INTEGRATION_TEST_DATABASE_URL` with
  the connection URL for a dedicated integration database and
  least-privileged role. Use a separate database from the application database
  so the role cannot connect to or read production application tables.
- `npm run validate:release` validates that URL before starting the test suite
  and maps it to `EXTERNAL_DATABASE_URL`, which is the database connection
  selected by the application when both URLs are present. The post-merge hook
  performs the same validation before dependency installation, preserves the
  live target in process-only `APPLICATION_DATABASE_URL`, and exports the test
  mapping explicitly.
- Release validation uses the preserved application URL only to confirm the
  expected application relation exists without selecting property rows. The
  application URL is never printed or used as the integration test connection.
- Grant the integration role only `CONNECT` and `CREATE` on the dedicated
  integration database. The role owns the random schemas it creates during a
  run, so it can clean up those schemas without being able to drop application
  schemas. Revoke its access to the application database and any application
  schemas/tables.
- To rotate the integration credential, create the replacement role/password
  on the dedicated database, grant it only `CONNECT` and `CREATE` there, and
  revoke `CONNECT` on the application database. Update only the release
  environment secret `INTEGRATION_TEST_DATABASE_URL`; do not change
  `DATABASE_URL`, `EXTERNAL_DATABASE_URL`, or application configuration.
- After rotation, run `bash scripts/post-merge.sh` in the release environment.
  The hook must validate the replacement URL, install from the lockfile, and
  run `npm run validate:release`. The integration setup creates a random
  schema in the dedicated database, applies the migration fixture and
  migrations, and removes that schema during cleanup. Use placeholders in
  documentation and logs; never print the connection URL or password.
- `npm run validate:release` and the post-merge hook fail if
  `INTEGRATION_TEST_DATABASE_URL` is missing or malformed. They run the
  integration suite through `npm run validate`.
- For local development only, `npm run validate` and
  `npm run test:integration` may fall back to `EXTERNAL_DATABASE_URL` or
  `DATABASE_URL`. Tests still use a random schema and must never be run against
  a production environment; this fallback is not a release safety boundary.

### Shortlets
- Units let as shortlets have prices and rules (`shortlet_settings`), bookings and one `booking_nights` row per night; its primary key prevents double bookings.
- Booking money posts to the same ledger as rent. Deposits stay out of the ledger unless part is kept.
- Airbnb and Booking.com calendars sync by iCal link: daily through `/api/cron/calendars` (needs `CRON_SECRET`), and when someone opens the shortlet calendar.
- Needs migration `0009_shortlets.sql` (`npm run db:migrate`) before deploying.

### Hotels
- The hotel's own system (Opera Cloud) runs the hotel. CrestManager keeps one row of totals per hotel per day (`hotel_days`), for reporting only, and payouts (`hotel_payouts`), which post to the ledger with the management fee.
- Report files are read in the browser (`client/src/lib/spreadsheet.ts`, `shared/hotel.ts`) and never uploaded. Excel and CSV work; XML and PDF don't.
- `hotel_codes` says what each hotel's transaction codes mean. Reports are worked out from it each time.
- Missing days are reported by the daily `/api/cron/rent-reminders` job.
- Needs migration `0010_hotels.sql` (`npm run db:migrate`) before deploying.

### Lease renewals
- A renewal (`lease_renewals`) is prepared by the manager and approved by the landlord. Approving adds the new term as its own lease with status `upcoming`, so its rent can be paid early.
- The daily `/api/cron/rent-reminders` job ends the old lease and starts the new one on its first day, and sends reminders 90, 60 and 30 days before a lease ends.
- The agreement text is fixed when the renewal is prepared. Each signature stores the signer's account, typed name, time and a SHA-256 fingerprint of that text. An unsigned renewal still starts.
- A cancelled renewal's lease goes back to `draft`, which keeps it out of rent, reports and reminders.
- Needs migration `0011_lease_renewals.sql` (`npm run db:migrate`) before deploying.

### Company staff
- A property manager's account is the company's main account and keeps every landlord, agreement and balance. Staff (`portfolio_staff`, `team_members`) have their own logins and act in its name.
- `teamGate` (`server/team-access.ts`) checks every staff request against `RULES` before any route runs. **A new route is refused to staff until it has a rule there**, and a test fails if one is missing. Name the records in the address (`:unit`, `:booking`) or in `body`, so their property is checked too.
- After the gate, `req.user` is the company and `server/team-context.ts` carries who is really acting. Queries about the company's properties must go through `managedBy()` or `manages()`, or staff would see every property.
- Money staff enter waits for a check (`checking`, or `pending` for rent) unless it is within their own limit. Nothing waiting posts to the ledger.
- What staff can open in the app is in `client/src/lib/access.ts`. That only hides things; the server decides.
- `activity_log` can't be edited or deleted, by database trigger.
- Needs migration `0012_team_portfolios.sql` (`npm run db:migrate`) before deploying.

### Alerts, freshness and two-step sign-in
- `server/alerts.ts` sends every alert. The in-app copy is always kept. Phone and email copies follow the person's switches: `paymentReminders` covers rent and payments, `maintenanceAlerts` covers repairs, and everything else is always sent. Only landlords get alert emails. Text messages aren't built (they need a paid provider), so that switch is hidden.
- Open pages refresh every 5 minutes (`client/src/lib/freshness.ts`), but not in the background, offline, while a form or dialog is open, or after 30 minutes untouched. If a refresh fails, the page keeps what it was showing and says so.
- A lease can only be given to a tenant the company invited or has housed (`canLetTo` in `server/routes.ts`).
- Two-step sign-in (`server/two-factor.ts`) uses an authenticator app. Its secret is encrypted with a key made from `SESSION_SECRET`, so changing that value locks out everyone who turned it on. Someone who loses both their phone and recovery codes needs their `two_factor` row deleted, after you've checked who they are.
- Needs migration `0013_two_step_sign_in.sql` (`npm run db:migrate`) before deploying. **Without it, nobody can sign in.**

### Applicant checks
- New tenants start as applicants (`tenant_applications`). Inviting one holds the unit. There is no account, lease or rent until approval, which creates all three in one transaction. `POST /api/tenants` is gone.
- The invitation is a private link that works for 7 days. It is made from `SESSION_SECRET`, so changing that value breaks every open link; send those again. The page sends it in the `x-application` header and keeps it out of the address bar.
- Checks are identity, work or income, and a guarantor (not for monthly rent). Didit only reports on identity; it never approves or rejects anyone. Work and guarantor checks are recorded by hand, with where the contact details were found.
- Staff can record the work check. Only the main account approves, asks for more or turns down. Approving without every check passed needs a written reason, which is logged.
- An applicant can correct their answers twice. The reason for turning someone down stays private. Landlords see that an applicant was approved, never their documents, where a company manages the property.
- The daily `/api/cron/rent-reminders` job also closes expired links and releases their units, sends one reminder 2 days before a link expires, and deletes unsuccessful applicants' answers and files 90 days after closing. Didit's copy is deleted at the same time. For approved applicants, Didit keeps its copy for as long as its data-retention setting says.
- Needs migration `0014_applicant_checks.sql` (`npm run db:migrate`) before deploying.

### Property details
- `region` is the area or estate and may be blank. `state` and `city` are required when a property is added or edited, but older properties have none until someone edits them.
- The lists (states, towns, building types, facilities) and how an address or unit name is written live in `shared/places.ts`. Use `placeOf()` and `unitName()` rather than joining the parts by hand. What the server accepts is in `shared/property.ts`.
- Tenants can see the caretaker's phone, never the owner's. A manager can add an owner's phone only where there is none.
- Needs migration `0015_property_details.sql` (`npm run db:migrate`) before deploying. **Without it, no page that reads properties works.**

### Production Considerations
- Static file serving through Express
- Session store backed by PostgreSQL
- Error handling with proper HTTP status codes
- File type is checked from the file's bytes; identity documents are stored in the database and only served to their owner and reviewers
- CORS and security headers configuration

The application is designed for scalability with clear separation of concerns, type safety throughout, and a robust authentication system supporting multiple user roles with appropriate access controls.