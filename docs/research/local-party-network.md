# Local party network feasibility

Updated December 15, 2026. This investigation informed the [registration and certificate decision](../adr/0009-party-link-registration.md). The initial target is existing internet-connected Wi-Fi with a local host computer. DNS and registration service implementation choices remain open pending the prototype. The [standalone prototype](../../scripts/network-prototype/README.md) is implemented. See the [party link evidence](../operations/network-party-link.md#evidence-from-december-14-2026) for the current manual DNS, certificate and host-side connection results. The [live iPhone trial](network-prototype-phase-1.md#live-results-on-december-15-2026) passed. Proceed to Phase 2.

## Approved prototype scope

Keep the experiment isolated in this repository. Use developer commands, Node.js, TypeScript, Fastify and the existing React photo preparation and QR components. Leave the desktop migration, installer, production game state and automatic registration out of the first connectivity test.

Use one disposable installation hostname under `play.thecrowdedtable.app` after checking parent-domain cookie scope. Keep the existing site's records and behavior intact. Serve the guest page, API and private photo transfers from one HTTPS origin, preferring port 443 with a configurable alternative. Generate one QR for that origin. Keep the hostname and port unchanged across the venue test.

| Phase | Evidence required |
| --- | --- |
| 1. Connectivity | Manually prepare one DNS-only address with a 60-second TTL. Rehearse DNS-01 against staging, then use a trusted production certificate. Prove a normal browser opens the QR without a warning or certificate installation and retrieves a verified local photo privately. See the [Phase 1 procedure and results](network-prototype-phase-1.md). |
| 2. Portability | Move the host between ordinary networks. Scan the same physical printout on both networks with fresh and returning browsers. Phase 1 verified the on-screen scan and decoded the print layout separately. Measure address update to successful reconnection, targeting two minutes. |
| 3. Resilience | Check continuing local play during an internet interruption, automatic recovery after restoration, filtering and isolation failures, and 20 concurrent simulated uploads with verified results. |
| 4. Automation | Prove automatic enrollment, isolation between installations and renewal with an unchanged QR. Restrict the registration service's DNS authority to the party namespace before enabling automated changes. Evaluate external delegation separately from Worker hosting. |

Provide a host view with network and certificate status, party QR, connected devices, upload results and stop controls. Give guests a bilingual camera/library flow with device-side compression, upload, private retrieval, thumbnail and confirmation. Automatically dispose of test photos.

Measure DNS, connection, certificate trust, file sizes, conversion attempts and duration, transfer time and throughput, retrieval and integrity, interruption and recovery, and address propagation. Exclude user interaction. Run automated checks before the short iPhone 14 Safari rehearsal. Include BlueStacks Chrome as supplementary coverage and use a second network during portability testing.

## Public DNS checks

The distributor identified `thecrowdedtable.app`. Read-only lookups returned `aitana.ns.cloudflare.com` and `kip.ns.cloudflare.com` as its nameservers. Before publication, `play.thecrowdedtable.app` returned NXDOMAIN for A and NS. A public CAA query at the parent returned no answer records. Recheck the specific proposed hostname and [inherited issuance policy](https://letsencrypt.org/docs/caa/) before issuance. These results do not establish account settings or permission to modify DNS.

For a trial in the current zone, a [DNS-only record](https://developers.cloudflare.com/dns/proxy-status/) would leave HTTPS traffic on the LAN. A [60-second TTL](https://developers.cloudflare.com/dns/manage-dns-records/reference/ttl/) is a starting point for measuring address changes. Actual reconnection time requires measurement. If the registration service needs a separate zone, Cloudflare supports [delegating a subdomain to another DNS provider](https://developers.cloudflare.com/dns/manage-dns-records/how-to/subdomains-outside-cloudflare/) on all plans.

Before using this parent domain with independent installations, check that existing applications do not share sensitive [domain cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#domain) with party hosts. Keep party sessions host-only. Check browser trust with a real production certificate. [Let's Encrypt staging certificates](https://letsencrypt.org/docs/staging-environment/) are suitable for automation rehearsal but cannot establish ordinary browser trust.

## First release on existing Wi-Fi

Try a publicly resolvable hostname for each installation that points to the selected adapter’s private LAN address. The launcher updates that address when the host moves the computer. With a valid certificate and a working lookup, a guest browser connects directly to the computer. Internet service can be needed for a first visit or reconnection. The game, its data and the photo transfer stay on the LAN. Require no public ingress, router port forwarding or cloud relay.

A public DNS entry reveals its hostname and target private IP to anyone who looks it up. Use an opaque name unrelated to the party or host. Explain the disclosure before registration. Generate keys on the host computer and keep update credentials scoped to the installation. The same hostname and port let the printed party link survive a move to another venue once DNS caches refresh.

### Provisioning options to investigate

| Candidate | Benefit | Constraint |
| --- | --- | --- |
| Free dynamic DNS with a host account | [Duck DNS](https://www.duckdns.org/spec.jsp) documents address and TXT updates for certificate validation. | Requires an account token. Test private address support, limits, isolation and the sign-up experience before selecting it. |
| Automated private-address registration | [Lancert](https://github.com/lucor/lancert) can register a private address and support automated DNS-01 validation. | Its issued credentials can update challenge records only. They cannot repoint the name after a move. Its [terms](https://lancert.dev/terms) also give no guarantee of permanent access. |
| Application-managed address registration | The distributor already has a domain. The launcher could obtain and update a hostname without a separate guest or host DNS account. | Requires operating a registration service, securing enrollment and supporting ongoing renewal. A free hosting tier still needs maintenance. |

### Distributor-operated registration

Use a dedicated subdomain for the installation names and limit DNS permissions to that namespace. The registration service would authorize an installation to update only its own address and prove control of its hostname. Keep the domain administrator’s credentials out of the installer. Each computer generates its own certificate key. [DNS-01 delegation](https://letsencrypt.org/docs/challenge-types/) allows validation without exposing the game server to the internet.

Check the existing DNS provider’s delegation and automation capabilities and the certificate authority’s issuance limits before a public rollout. [Let’s Encrypt](https://letsencrypt.org/docs/rate-limits/) currently allows 50 new certificates per registered domain in seven days by default. Different installation subdomains under the same registered domain share this limit. Test enrollment using a staging authority before production issuance. The manual trial has one DNS-only A record. The automated registration service remains unimplemented.

### Registration and certificate trade-offs

The [setup decisions](../adr/0004-local-party-hosting.md) require an installation to keep its name when it moves. Duck DNS needs a host account token. Lancert cannot update an assigned address. [ForgeDNS](https://forgedns.com/) documents address and alias updates, but its published API does not establish support for the required certificate challenge records. None of these options has demonstrated the entire flow.

One candidate is a small registration service that keeps an opaque name bound to an installation's public key. The host computer would sign requests to change the private address or publish a temporary DNS challenge for that name. Keep the DNS administrator token, game data and certificate private key out of this exchange. The service would need safeguards against automated enrollment, unauthorized updates and exhausted issuance limits.

- **Service hosting.** A [Cloudflare Worker](https://developers.cloudflare.com/workers/platform/pricing/) is one candidate for low-volume requests. Choosing a Worker does not require the same provider to serve the party DNS records. Check DNS permissions separately. Cloudflare's [separate child zone setup](https://developers.cloudflare.com/dns/zone-setups/subdomain-setup/) requires Enterprise. Adding an ordinary record to an existing zone is different. Verify that the proposed service can be restricted to the party namespace before relying on it.
- **Certificate ownership.** With a locally generated private key, [Let's Encrypt's integration guide](https://letsencrypt.org/docs/integration-guide/) identifies the person deploying the software as the subscriber. Include its current agreement in preparation. The app could manage the ACME account and renewal without an external dashboard. [DNS-01](https://letsencrypt.org/docs/challenge-types/) establishes domain control without a public game listener.
- **Capacity.** Count new installations across the registered domain, including unrelated uses. Moving between networks while keeping the hostname and valid certificate needs only an address update. [Qualifying ACME Renewal Information renewals](https://letsencrypt.org/docs/rate-limits/#ari-renewals) are exempt from rate limits. Check renewal on launch and while active. A computer left off for months may need internet access before it can host again.
- **Privacy and retirement.** Public certificates can expose names through [Certificate Transparency](https://letsencrypt.org/docs/rate-limits/#new-certificates-per-registered-domain). Reserve retired names against reassignment so old printouts cannot lead to another installation. Offline removal of application data cannot immediately notify an external service. Test expiring stale address records separately from ownership of the name.

### Practical test before provider selection

Use a test installation and two ordinary networks with different LAN addresses. Establish a new guest connection, transfer a disposable image, move the computer, update DNS and retry the same printed code from both a returning and a fresh browser. Measure how long stale answers persist. Interrupt internet service while the local network remains up. Check existing sessions, a fresh connection, retry behavior and recovery after service returns separately.

Check failure reporting on networks that filter private DNS answers or isolate guests. [Plex documents the same DNS filtering issue](https://support.plex.tv/articles/206225077-how-to-use-secure-server-connections/). A laptop’s successful lookup cannot prove the phone’s resolver or network route works. Keep the phone test optional. Recommend another compatible network if needed, without disabling router protections or falling back to HTTP.

## Windows hotspot investigation

[Windows Mobile Hotspot](https://support.microsoft.com/en-us/windows/experience/connectivity-networking/use-your-windows-device-as-a-mobile-hotspot) can share an existing connection over Wi-Fi. Windows exposes a [tethering API with a maximum client count](https://learn.microsoft.com/en-us/uwp/api/windows.networking.networkoperators.networkoperatortetheringmanager) and [capability requirements](https://learn.microsoft.com/en-us/uwp/api/windows.networking.networkoperators.networkoperatortetheringmanager.createfromconnectionprofile). Sharing a connection alone does not establish that the hotspot can resolve our hostname offline or accommodate the party.

The development computer exposes the API. The hotspot was left stopped and capacity was not measured. A future trial should check permissions, available client slots, laptop sleep and restart behavior, and whether a fresh phone reaches trusted HTTPS with and without an upstream connection. Count phones rather than teams. Twenty teams can use more than twenty devices.

## Follow-up goal for fully offline play

A guest arrives after the internet connection has gone down. Their phone has never visited the party link. It must locate the host computer, trust its HTTPS certificate, load all app assets, join the lobby and submit a photo. A successful reload from a previously connected phone can hide a dependency on cached DNS or an existing connection.

## What the rehearsal already proves

The earlier phone gateway scripts take a manually selected LAN address and use a private root certificate trusted separately on each phone. That works for development. Installing that root on the laptop does not establish trust on guest devices. The app uses secure session cookies, [secure-context UUIDs](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) and browser storage for recovery.

Reuse the bilingual invitation controls and the phone probe’s round trip. The probe transfers 33 known bytes, compares the readback and checks that an unauthorized read fails. For the packaged app, report the result back to the launcher for the current network and discard the test data. The existing health endpoint alone cannot establish that a guest phone can reach the computer or transfer bytes.

### Candidate for an offline trial

1. During online preparation, obtain a unique, opaque hostname and a publicly trusted certificate for this installation. Generate the private key locally. A [DNS-01 challenge](https://letsencrypt.org/docs/challenge-types/) proves control of the public name without exposing the game server to the internet. No guest data is needed for issuance. A free DNS provider with a [TXT record API](https://www.duckdns.org/spec.jsp) is one research lead. Availability, account setup, permitted automation, renewal and long-term control of the name need separate checks.
2. Keep the certificate chain and key available on the host computer. Check coverage through the event and planned download window before leaving home. Automate renewal while online, with clear notice if action is required. [Certificate lifetimes change](https://letsencrypt.org/upcoming-features/). Never [ship a shared private key](https://letsencrypt.org/docs/certificates-for-localhost/) or fall back to an insecure link.
3. On a compatible party router, reserve a LAN address for the host computer and map the certificate hostname to it locally. For example, GL.iNet documents [address reservations](https://docs.gl-inet.com/router/en/4/interface_guide/lan/#address-reservation) and [local host rules](https://docs.gl-inet.com/router/en/4/interface_guide/dns/#edit-hosts). These features are candidates for testing. They are not universal and do not establish compatibility with every phone.
4. Keep the party link and port stable. Serve the app, API, private media and bundled decoder through the same HTTPS origin if practical. Moving between networks then changes the local address mapping without changing the printed game QR. Recheck the mapping on arrival, especially when switching between Ethernet and Wi-Fi. Changing the Wi-Fi credentials still requires updating the optional Wi-Fi QR.

### Why simpler approaches fall short offline

| Approach | Limitation |
| --- | --- |
| Scan the laptop’s private IP or a .local name | Publicly trusted certificates exclude reserved IP addresses and internal names under the [CA/Browser Forum requirements](https://cabforum.org/working-groups/server/baseline-requirements/requirements/). Local discovery alone does not establish trust. |
| Use a public DNS record pointing at the laptop’s private IP | A new phone may need an external lookup. Router DNS rebinding protection may also filter private answers. It cannot be the only path for an offline game. |
| Use a public tunnel | A disconnected venue loses the route. The game must keep working locally. |
| Assume every phone uses the router’s DNS | A custom [secure DNS provider](https://support.google.com/chrome/answer/10468685?hl=en) or VPN can bypass the local answer. [Client isolation](https://documentation.meraki.com/Wireless/Operate_and_Maintain/How_Tos/Firewall_and_Traffic_Shaping/Wireless_Client_Isolation) can also block the route to the computer. Report failures without instructing guests to weaken security settings. |

An existing router with local host rules can meet the same design as a dedicated router. A computer-only installer cannot assume permission to configure venue equipment. A public installation service would also need a domain operator, per-installation authorization and a plan for [certificate issuance limits](https://letsencrypt.org/docs/rate-limits/).

### Checks before calling a network offline-ready

- With the router disconnected from the internet and cellular unavailable, try the actual printed link from a fresh browser on a separate device. Verify trusted HTTPS, lobby, team sign-in, a new photo, private readback and the offline availability of lazy assets. Check both native and fallback decoding. Confirm that no external game service is needed.
- Disconnect and reconnect the internet during play. The app should rely on a direct game request because [browser online status is unreliable](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine). Check internet-dependent apps separately with cellular enabled. [Wi-Fi Assist](https://support.apple.com/en-us/102228) and [Android network selection](https://developer.android.com/develop/connectivity/network-ops/reading-network-state) do not guarantee simultaneous access.
- Move the same saved game between two networks. Verify the same link reaches the correct game, existing sessions resume when valid, and pending uploads reconcile. Changing the scheme, hostname or port changes the [browser origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy) and can strand [IndexedDB recovery copies](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API). Rejoining with a PIN restores server-side team data, but does not move those copies.
- Exercise expired certificates, incorrect device clocks, an unavailable local DNS answer, a blocked inbound port and a network that isolates clients. Distinguish a successful check on one device from a guarantee for all guests. Keep the check optional.
