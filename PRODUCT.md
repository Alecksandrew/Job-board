# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Job seekers looking for an easier way to find and get a job.

## Product Purpose

Make job hunting easier by surfacing new, relevant openings quickly and letting users track and manage jobs through a clear, reliable interface.

## Positioning

Custom alerts that run throughout the day to surface new jobs as soon as possible, paired with a comprehensive, reliable set of filters and an easy-to-use UX/UI.

## Operating Context

Web application built as a monorepo with `apps/web` (Next.js) and `apps/api` (NestJS, Prisma, Supabase). The domain model includes jobs, sources, source run logs, alert profiles, sent notifications, users, and per-user job status entries.

## Capabilities and Constraints

- Custom job alerts running throughout the day to bring new jobs ASAP.
- Comprehensive and reliable filtering.
- User job status tracking and notifications.
- Must support English and Portuguese initially, with architecture ready to expand to additional languages in the future.
- Authentication via Supabase (planned/in progress; see `apps/web/.env.example`).
- Product name is **Sync Jobs**. Domain/hosting and final visual assets are not yet defined.

## Product Principles

- Surface newly posted relevant jobs as quickly as possible via always-on custom alerts.
- Keep filtering comprehensive, trustworthy, and predictable.
- Prioritize ease of use and clarity over unnecessary complexity.
- Build for multilingual expansion from day one (English and Portuguese first).

## Accessibility & Inclusion

- Target at least **WCAG AA** compliance across the web app.
- Support English and Portuguese initially, extensible to additional languages later.
