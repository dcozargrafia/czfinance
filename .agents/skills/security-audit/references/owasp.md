# OWASP editions in use

What each category means is on its page at OWASP. This file holds which edition the audit follows and which [checks](checks.md) cover each category. `update` in [SKILL.md](../SKILL.md#update-the-owasp-editions) is the way to change it.

| List | Edition | Last checked | Official page |
| --- | --- | --- | --- |
| OWASP Top 10 | 2025 | 2026-12-31 | <https://owasp.org/www-project-top-ten/> |
| OWASP API Security Top 10 | 2023 | 2026-12-31 | <https://owasp.org/www-project-api-security/> |

## Is there a newer edition?

```bash
curl -fsS https://raw.githubusercontent.com/OWASP/www-project-top-ten/master/index.md | grep -i 'current released version'
curl -fsS https://raw.githubusercontent.com/OWASP/www-project-api-security/master/index.md | grep -iE '^## API Security Top 10'
```

Each line names the current edition. When one prints nothing, the page changed: open the official page instead, and fix the command here.

## OWASP Top 10:2025

| Category | Checks |
| --- | --- |
| A01 Broken Access Control | OWN-1, OWN-2, OWN-3, OWN-4, AUTH-1, ADMIN-1, ADMIN-2, ADMIN-4, GUEST-1, MCP-1, MCP-2, OUT-1, FILE-1, DATA-1, WEB-2, WEB-3 |
| A02 Security Misconfiguration | WEB-1, WEB-2, CONF-1, CONF-2, CI-2 |
| A03 Software Supply Chain Failures | DEP-1, DEP-2, DEP-3, CI-1, CI-2 |
| A04 Cryptographic Failures | BANK-1, AUTH-4, AUTH-5, ADMIN-3, OUT-2, OUT-3, CONF-1 |
| A05 Injection | INJ-1, INJ-2, INJ-3, DATA-2 |
| A06 Insecure Design | LIMIT-1, LIMIT-2, LIMIT-3, OUT-4, ADMIN-3, GUEST-1, MCP-4 |
| A07 Authentication Failures | AUTH-1, AUTH-2, AUTH-3, AUTH-4, AUTH-5, MCP-1, MCP-3 |
| A08 Software or Data Integrity Failures | BANK-2, OUT-2, CI-1, CI-2, DATA-3 |
| A09 Security Logging and Alerting Failures | LOG-1, LOG-2 |
| A10 Mishandling of Exceptional Conditions | ERR-1, ERR-2, ERR-3, LIMIT-3 |

## OWASP API Security Top 10:2023

| Category | Checks |
| --- | --- |
| API1 Broken Object Level Authorization | OWN-1, OWN-2, OWN-3, FILE-1 |
| API2 Broken Authentication | AUTH-1, AUTH-2, AUTH-3, AUTH-4, AUTH-5, MCP-1, MCP-3 |
| API3 Broken Object Property Level Authorization | OWN-4, DATA-1, BANK-1 |
| API4 Unrestricted Resource Consumption | LIMIT-1, LIMIT-2, OUT-4, FILE-2 |
| API5 Broken Function Level Authorization | ADMIN-1, ADMIN-2, ADMIN-4, GUEST-1, MCP-2, WEB-3 |
| API6 Unrestricted Access to Sensitive Business Flows | ADMIN-3, GUEST-1, LIMIT-1, LIMIT-3 |
| API7 Server Side Request Forgery | OUT-1 |
| API8 Security Misconfiguration | WEB-1, WEB-2, CONF-1, CONF-2, ERR-1 |
| API9 Improper Inventory Management | CONF-2, CONF-3 |
| API10 Unsafe Consumption of APIs | BANK-2, BANK-3, INJ-3, MCP-4, OUT-3 |

## Not followed

The OWASP lists for LLM applications and for MCP (still a beta on 2026-12-31) are not audited category by category: the app runs no model. What applies to a server that agents connect to is in the MCP checks. Look at this again if the app starts calling a model, or when the MCP list has a final release.
