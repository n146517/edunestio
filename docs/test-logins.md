# Test logins (private repo, demo data only)

Password for all demo users: `Demo@12345`

This is the value of `Seed__DemoUserPassword` used in `docs/how-to-run.md`. The API seeder only applies it when users are first created. If your local database was seeded with a different value, that value is the password.

| Username | Password | Role | Tenant | Sign in at |
|----------|----------|------|--------|------------|
| `superadmin` | `Demo@12345` | PlatformOwner | platform | Owner portal `/owner/login` |
| `riverdale.admin` | `Demo@12345` | SchoolAdmin | Riverdale (1) | School sign-in `/login` |
| `riverdale.teacher` | `Demo@12345` | Teacher | Riverdale (1) | School sign-in `/login` |
| `riverdale.student` | `Demo@12345` | Student | Riverdale (1) | School sign-in `/login` |
| `hillside.admin` | `Demo@12345` | SchoolAdmin | Hillside (2) | School sign-in `/login` |

`superadmin` (formerly `platform.owner`, renamed by `database/modules/43_owner_school_access.sql`) is refused by the school sign-in. After signing in at the owner portal, use the **Open school portal…** dropdown in the header to view any school as its School Admin. See [roles-and-permissions.md](roles-and-permissions.md).

In development builds the login page lists these accounts (click to fill). They are hidden in production builds.

Do not reuse these credentials outside local testing.
