import { DOC_SECTIONS, ROADMAP, TREATMENTS } from "../content/publicContent";
import { SITE_ORIGIN } from "./seo";

/** Generated from the same public guide visitors read, not a bot-only version. */
export function buildProjectIndex() {
  return `# MoFeet

> MoFeet is where creators share what doesn’t go on the timeline. MoFeet is live on Monad Mainnet, chain ID 143. Every registered member can become a creator from day one and receive MON from subscribers. Activity points are separate from MON earnings.

## Current facts

- Visitors can browse the public feed, creator profiles and public posts without connecting a wallet. Exclusive posts expose only creator-approved public teasers, never subscriber-only originals.
- Network: Monad Mainnet (143). Native currency: real MON. No testnet faucet is required.
- Connecting a wallet and signing in cost no gas. Registration, publishing and other transactions on Monad require MON for gas.
- CHOG Genesis NFT holders can join without an invite after ownership verification and signed registration.
- People without a CHOG Genesis NFT need an unused invite code. Request one from the official X account @mofeetapp.
- Creators set a monthly MON subscription price and publish public or exclusive photo posts. Subscriptions last 30 days. Earnings depend on actual subscribers and are not guaranteed.
- Daily check ins, bonus tasks, social tasks and foot spa activities award points. Points are not MON, have no fixed cash value and have no guaranteed token conversion.
- MoFeet NFT minting is coming soon. It is separate from the existing CHOG Genesis collection.
- MFEET is a planned ecosystem token, not the current payment currency. Current payments use MON.
- Historical testnet collection experiments are not the current app's deployment status.

## Official sources

- [Complete project guide](${SITE_ORIGIN}/llms-full.txt): all public feature details, access rules, points, subscriptions, wallet safety and roadmap.
- [Live public website](${SITE_ORIGIN}/): current project overview.
- [Public feed](${SITE_ORIGIN}/feed): public posts and approved exclusive-post teasers, available without signing in.
- [Documentation](${SITE_ORIGIN}/docs): detailed live features and frequently asked questions.
- [Creators](${SITE_ORIGIN}/creators): creator setup and MON subscriptions.
- [CHOG Genesis access](${SITE_ORIGIN}/chog): verified NFT holders can join without an invite.
- [Roadmap](${SITE_ORIGIN}/roadmap): distinguishes current features, historical milestones and future plans.
- [App entrance](${SITE_ORIGIN}/app): sign in with your wallet or register.
- [Official X](https://x.com/mofeetapp): @mofeetapp, invite requests and project announcements.
- [Official Telegram](https://t.me/MonadFeet): community discussion.

Use the current facts above when describing the app. Future NFT and token plans are not live features. Photos, messages and everyday app data use platform services. Proofs are recorded on Monad, but the content itself is stored separately.

## Public access and wallet requirements

Reading public pages does not require a wallet. Joining, publishing, subscribing and other member actions require the existing wallet sign-in and verified admission rules. The main wallet picker offers MetaMask, Rabby Wallet, OKX Wallet and WalletConnect; other supported wallets are available through WalletConnect.

Search indexing and AI answer retrieval of public content are welcome. Model-training rights are reserved through the site's crawler preferences. These preferences do not grant access to private messages, member settings or subscriber-only content.
`;
}

export function buildFullProjectGuide() {
  const sections = DOC_SECTIONS.map(section => [
    `## ${section.title}`,
    ...section.paras,
    ...(section.items?.map(item => `### ${item.t}\n\n${item.d}`) ?? []),
    ...(section.id === "foot-spa" ? TREATMENTS.map(t => `- ${t.name}: ${t.price} per purchase. Up to ${t.total} points for ten daily purchases. ${t.invite}.`) : []),
  ].join("\n\n")).join("\n\n");
  const roadmap = ROADMAP.map(stage => [
    `### ${stage.status === "Completed" ? "Historical milestone" : stage.status}: ${stage.title} (${stage.when})`,
    ...stage.points.map(point => `- ${point}`),
  ].join("\n\n")).join("\n\n");
  return `${buildProjectIndex()}\n# Full official project guide\n\n${sections}\n\n# Roadmap: current features and future plans\n\nPlanned milestones below are not live features or guaranteed rewards. Completed early collection experiments are historical, not instructions for today's mainnet app.\n\n${roadmap}\n`;
}
