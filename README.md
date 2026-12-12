# PXS Coin — Supabase-ready Node.js app

## Included
- Existing single-page PXS Coin frontend, now placed in `public/index.html`.
- Reference-matched PXS registration artwork, dashboard hero artwork, and optimized official coin logo in `public/assets/`.
- Node.js backend with an optional Supabase-backed API mode.
- Existing SQLite API retained as a local compatibility mode if Supabase environment variables are absent.
- Render blueprint and `.env.example`.

## Supabase production mode

Set all four variables in the hosting provider's private environment settings:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | The active publishable key |
| `SUPABASE_SECRET_KEY` | Your private `sb_secret_...` key |
| `APP_URL` | The exact deployed website URL, e.g. `https://your-app.onrender.com` |

**Never** add the secret key to `public/index.html`, a `NEXT_PUBLIC_` variable, Git, or chat.

The app uses Supabase Auth for signup/login/password recovery and the `pxs_coin` schema for profile, wallet, mining-session and daily-reward data. Mining start/claim and daily rewards call the existing authenticated database RPC functions.

## Supabase dashboard checklist before production

1. In **Authentication → URL Configuration**, set Site URL to the deployed `APP_URL`.
2. Add the deployed `APP_URL` (and local development URL if needed) to Redirect URLs.
3. Ensure Email provider is enabled and email confirmations are configured. Configure a production SMTP provider before public launch; Supabase's default email service is rate-limited.
4. Ensure `pxs_coin` is listed under **API → Exposed schemas**.
5. Keep the `sb_secret_...` key only in Render's private environment variables.
6. Verify the `handle_new_auth_user` trigger is enabled and the three RPCs exist:
   `pxs_coin.start_mining()`, `pxs_coin.claim_mining()`, `pxs_coin.claim_daily_reward()`.

## Deploy to Render

1. Push this folder to a private GitHub repository.
2. In Render, create a **Web Service** from that repository.
3. Render can use `render.yaml`, or set Build Command `npm install` and Start Command `npm start`.
4. Add the four environment variables above in Render. Do not paste the secret into source files.
5. Deploy, then open the service URL.

The free Render instance may sleep when idle; choose an always-on plan for a production-facing rewards app.

## Run locally

Requires Node.js 22.13+.

```sh
cp .env.example .env
# Fill in real values locally; do not commit .env
npm start
npm test
```

The server reads environment variables from the process environment; use your shell or a local dotenv loader if you want automatic `.env` loading.

## Current limitations to resolve before public launch

- Referral bonus qualification and payout need a dedicated, atomic database function tied to verified email and mining threshold. The current referral table is created on signup, but this package does not yet pay the referral reward.
- Wallet withdrawal/transfer functionality is not implemented; balances are pre-launch reward points and have no cash value.
- Transaction history, notifications, admin dashboard and announcements are not yet wired into the frontend.
- The UI's live mining counter is an estimate; authoritative earnings are calculated by PostgreSQL when the session is claimed.
- Legacy SQLite accounts are not automatically imported into Supabase Auth. A controlled account migration is required if there are existing users.
- Verify email confirmation and password recovery end-to-end after configuring Supabase Auth redirect URLs and SMTP.
- Do not market the simulated pre-launch reward points as blockchain mining or a tradable token.


## PXS project status and proposed tokenomics

The `Tokenomics` tab is a **working proposal for discussion only**. It currently displays an illustrative 1,000,000,000 PXS maximum supply and draft allocation:

| Proposed allocation | Share | Illustrative amount |
|---|---:|---:|
| Community rewards | 40% | 400,000,000 PXS |
| Ecosystem and development grants | 20% | 200,000,000 PXS |
| Treasury and sustainability reserve | 15% | 150,000,000 PXS |
| Core team | 10% | 100,000,000 PXS |
| Liquidity provision reserve | 10% | 100,000,000 PXS |
| Advisors and strategic contributors | 5% | 50,000,000 PXS |
| **Total** | **100%** | **1,000,000,000 PXS** |

These figures and vesting schedules are illustrative recommendations only. They are not deployed, minted, reserved, approved, or binding. Do not advertise them as final tokenomics until the project team formally approves them and publishes the final documentation.

### Current implementation status

- The current mining-style dashboard counter and reward balances are **pre-launch platform points**, not blockchain mining or a live token.
- The current package does not implement a blockchain, token contract, wallet connection, token transfer, withdrawal, redemption or exchange integration.
- There is no confirmed token network, contract address, launch date, market price, listing, conversion ratio or guaranteed conversion from points to tokens.
- Referral reward behavior differs by backend mode: the local SQLite compatibility mode has referral payout logic covered by tests; verify and complete the equivalent atomic qualification/payout workflow in Supabase mode before production.
- The Tokenomics page describes possible future utility and launch requirements. It does not make those features operational.

### Before any token launch

Complete qualified legal and tax review for the Philippines and any other target jurisdictions; define the operating entity and accountable team; finalize token supply, allocations, emissions, vesting and utility; publish terms, privacy and risk disclosures; commission independent smart-contract and security audits; establish multi-signature treasury controls; test all user flows; and disclose any required registrations, approvals or restrictions. This checklist is not a determination of legal requirements or regulatory approval.

Pax Silica is an independent international strategic initiative. This PXS project makes no claim of official partnership, endorsement, funding, authorization or technical integration with Pax Silica or any government.
