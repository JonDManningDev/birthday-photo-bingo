# Keep one trusted party link per installation

The same printed invitation must work at home and at the venue. The [independent DNS options reviewed](../research/local-party-network.md) did not demonstrate both account-free setup and address changes with automated certificate validation. Operate a small registration service under a dedicated namespace of the distributor's existing domain, aiming for no extra recurring cost. Require a feasibility prototype before selecting the service and DNS providers.

## Registration

- During [network preparation](0004-local-party-hosting.md), generate an installation identity on the host computer. Require a one-time invitation code during the pilot. Assign a random hostname unrelated to the host or party. Require no personal registration, email address or password.
- Bind the name to the installation identity. Authorize updates only for its assigned name. Publish the approved adapter's private address. Save registration credentials in [Windows-protected storage](0007-local-data-and-media.md). Keep only the information needed to operate and protect the service.
- Remove stale address records after 30 days of inactivity while reserving the hostname. Restore the address on return after checking the network. Retire the identity on explicit application data removal. Never reassign a retired name. An offline uninstall cannot immediately notify the service, so an abandoned name must remain unavailable even after its address expires.

## Certificates

Use Let's Encrypt with [DNS-01 validation](https://letsencrypt.org/docs/challenge-types/). Present the subscriber agreement during setup. Have the launcher manage ACME registration, issuance and renewal. Give each installation a separate certificate and keep its private key on the host computer. Changing the address alone does not require replacing a valid certificate.

Check certificate health on launch, during network preparation, before serving guests and periodically while running. Follow the certificate authority's recommended renewal window. If a long-idle installation needs internet access to renew, keep local management available. Require trusted HTTPS for guests.

## Acceptance

Prove automated registration, issuance, renewal, private address resolution, direct photo transfers, continued play through internet interruption and reuse of one QR across networks. Exercise filtered DNS and isolated guests. Track [issuance limits](https://letsencrypt.org/docs/rate-limits/) across the registered domain during the invitation-only pilot. Reassess capacity and abuse prevention before opening enrollment.
