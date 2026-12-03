# Salaries: the Salary viewer role

Owner decision, 3 Dec 2026: salaries in every Munaxa application are seen only by people given one
dedicated role. In Munaxa School that role is **Salary viewer** (`SalaryViewer`), whose only
permission is `hr:salary:read`.

- **What it covers.** The pay on an employment contract: base salary, currency, allowances and
  benefits. Without `hr:salary:read` the contract API returns these as `null` and refuses (403) a
  create, edit or renewal that tries to set them. The contracts tab hides them and says why.
- **Nobody else holds it.** `permissionsForRole` leaves it out of SchoolAdmin's `'*'`
  (`DEDICATED_ROLE_PERMISSIONS`), the boot-time RBAC sync therefore never grants it to another
  role, and the role editor drops it from every role but Salary viewer, so an administrator cannot
  put it into their own or a custom role. A school administrator gives the role on the Users screen.
- **On its own it opens nothing.** It shows the pay to someone whose other roles already open the
  contracts tab (`hr:contract:read`) and lets them set it with `hr:contract:manage`.
- **Existing schools** get the role from migration `20261203140000_salary_viewer_role`; nobody is
  given it automatically.
- Renewing a contract without the role creates the new contract without pay; a Salary viewer adds
  it afterwards.

Munaxa Work does the same with `work-salary-viewer` (Work ADR-0088, Identity ADR-0017).
