# Security Policy

## Supported versions

Security fixes are released for the latest `1.x` version of `yumemi`. Please upgrade to the latest release before reporting an issue.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's private vulnerability reporting for this repository: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or pull request for a suspected vulnerability.

Include, where you can:

- the affected module or runtime file and the `yumemi` version;
- a description of the impact and the conditions under which it occurs;
- a minimal reproduction (a declaration, a request, or a test).

## What to expect

- We acknowledge a report within 3 business days.
- We confirm or reject the report and tell you our assessment within 10 business days.
- We aim to release a fix for a confirmed vulnerability within 30 days, and credit the reporter in the changelog unless you ask us not to.

## Scope

In scope: the `yumemi` runtime (`src/yumemi/server/*`), the request pipeline and its defences (origin checks, cookie handling, sealed values, secrets, database isolation), and the typed element tree that prevents injection into HTML and CSS.

Out of scope: vulnerabilities in your own application code, in dependencies (report those upstream), and in the deployment platforms.
