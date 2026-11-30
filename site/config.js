/* =========================================================
   HERONHOOD — the ONE file with token + link data. Every page reads window.HERONHOOD
   and re-reads this file every ~15 s, so a new CA or link shows up without a reload.
   Empty ('') = "CA coming soon" in the home hero / COMING SOON dialog for links.
   launch.py edits this file at launch. Only TRUE data. No roadmap, no launch time.
   ========================================================= */
window.HERONHOOD = {
  name: 'Heronhood',
  ticker: 'HERONHOOD',
  website: 'https://heronhood.xyz',
  redirectToDomain: true,    // set true once heronhood.xyz serves: *.pages.dev visitors then go to heronhood.xyz
  chain: 'Robinhood Chain',
  chainId: 4663,
  launchpad: 'Pons',

  // Contract address (CA): written by launch.py AFTER the token exists. Shown ONLY in the home hero.
  contractAddress: '0x88F1265a140D9163553d24a84DE903d0195752DB',

  // Launch time shown in the CA box until the CA exists, UTC only (e.g. 'Launch today · 18:00 UTC'). '' = just "CA coming soon".
  launchAt: 'Launch today · 18:00 UTC',
  launchAtFrom: '2026-11-30T16:00:00Z',  // the launchAt text appears from this moment (UTC) on; before it the box says "CA coming soon"

  supply: '1,000,000,000',

  // Disclosure (binding project rule): EVERY wallet owned by the dev or team, including launch whitelist wallets.
  // Shown on /token. launch.py refuses to publish a CA while this list is empty.
  //   { address: '0x…', role: 'Creator' | 'Whitelist' | 'Team', rule: 'when it may sell, in plain words' }
  devWallets: [
    { address: '0xde910a8ece2c10fa2efec22512703faa57886548', role: 'Creator', rule: 'No sell rule announced yet. Every move is public on the explorer.' },
    { address: '0xe004f7cf7e353b1a64701a9c7fc900b0c22787a3', role: 'Whitelist', rule: 'No sell rule announced yet. Every move is public on the explorer.' },
    { address: '0xf186857f222379a6d723d6c4223fd3e7f5708d5e', role: 'Whitelist', rule: 'No sell rule announced yet. Every move is public on the explorer.' },
    { address: '0x953f698ab9061f8751369b9854df1d88a4f5713e', role: 'Whitelist', rule: 'No sell rule announced yet. Every move is public on the explorer.' },
    { address: '0xc6d7a43fb8518256b6ebe85dfb69768ef4befceb', role: 'Whitelist', rule: 'No sell rule announced yet. Every move is public on the explorer.' },
  ],
  keepOnlineDays: 30,   // site, X and Telegram stay up at least this long after launch

  // Holder tiers (balance of $HERONHOOD on Robinhood Chain, read on-chain at the moment of use)
  holderMin: 1000000,  // Holder
  proMin: 5000000,     // Pro

  // Buyback & burn proof: the public wallet that receives creator fees and the burn address it sends bought tokens to.
  treasury: '',        // set when the dev wallet is known; '' = proof page says "starts after launch"
  burn: '0x000000000000000000000000000000000000dEaD',

  links: {
    x: 'https://x.com/heronhoodxyz',          // https://x.com/<handle> — set by launch.py x=
    telegram: 'https://t.me/heronhood',   // https://t.me/<channel> — set by launch.py tg=
    github: 'https://github.com/heronhoodxyz/heronhood',   // public source code (repo heronhood)
    pons: 'https://ponsfamily.com/launchpad/0x88F1265a140D9163553d24a84DE903d0195752DB',       // empty = automatic: https://ponsfamily.com/launchpad/<CA>
  },

  // Robinhood Chain (public). publicnode first: the official host is DNS-blocked by some ISPs.
  rpc: ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://rpc.mainnet.chain.robinhood.com'],
  explorer: 'https://robinhoodchain.blockscout.com',
};
