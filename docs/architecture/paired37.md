# Candidate measurement, 15 December 2026

Runs 49666659216 and 49666930227. Exact frontend native ingress and edge renderer from artifact 16863706552, acquired with digest verification. The probe used the real production owner 52e59b8f-fc8c-4019-8b41-00c5faf40fe0 and verified all 174 trace joins. Diagnostic Worker 4555bb0c-5451-42aa-b865-ffde6d8664ef emitted only summary data after it consumed the rendered page. No customer bodies or credentials were collected. The probe host differs from production so timings cannot certify public HTML delivery.

The direct path used the named production entrypoint. Edge, Smart, West and East added an identical private relay before this entrypoint. Their Worker versions were 705173a4-eb5f-453c-8451-473edb4a8782, ff4167fe-dfa5-4fb4-b028-0c2a03532d19, 9eb8b1e1-221c-4cd8-b579-94e9184becad and beea5f2e-0731-4183-9e5d-e7ebb41dbef0. The Smart arm had insufficient training and ran locally. These compare routes to a fixed singleton. They cannot substantiate relocating the authority.

The two runners used fresh TLS with no session reuse and one keep-alive pool per round. TTFB includes DNS, TCP and TLS where applicable. The independent measurements used Globalping. Source city is separate from ingress. Chicago did not establish ORD. Dallas p75 reached 668 ms in the first three rounds. Do not promote on these results alone.

Ray a6a8fcb12dd33599-DFW had 669 ms to service headers, 287 ms inside the handler and 161 ms in the authority path. Owner invocation wall time was 301 ms and CPU time was 15 ms. Investigate dispatch and admission with the provider using the trace IDs in paired37.csv. These times overlap.
