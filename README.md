# PrayerWalk V3 — multi-user community beta

PrayerWalk V3 connects the existing mobile-first prayer walking prototype to Supabase.

## What V3 adds
- Email/password accounts with persistent sessions
- Private cloud-saved GPS routes per user
- Cross-device personal walk history
- Real community reflections shared only when a walker chooses to share
- Shared “Prayed with you” encouragements
- Shared prayer focuses
- Privacy-preserving community coverage and community stats
- Exact routes remain owner-only via Supabase Row Level Security

## Privacy design
- Raw route lives only in `walks` and is readable only by its owner
- Community posts contain no route geometry
- Community coverage rounds GPS contributions to broad cells and suppresses public cells until at least 3 distinct users have contributed
- Demo walks do not contribute to community coverage

## One Supabase dashboard setting still required
For email confirmation links, configure the hosted Supabase project's Auth URL settings so this URL is allowed:

`https://camwenham-creative.github.io/prayerwalk-prototype/`

Set it as the Site URL and/or an allowed Redirect URL in Supabase Auth > URL Configuration.

## Deployment
Replace the existing GitHub Pages files with this folder's contents and commit to `main`.
