import fbPosterArt from '../../assets/images/poster_fb_illustrated_people_1798110922438.jpg';
import igRocketArt from '../../assets/images/poster_ig_rocket_laptop_1798110923447.jpg';
import xBillboardPhoto from '../../assets/images/poster_x_highway_billboard_1798110924924.jpg';
import tiktokRocketArt from '../../assets/images/poster_tiktok_3d_rocket_1798110925465.jpg';
import ytOwnerPortrait from '../../assets/images/poster_yt_owner_cutout_1798110926905.jpg';
import launchTodayEditorial from '../../assets/images/launch_today_editorial_1798329330417.jpg';
import launchTodayEmerald from '../../assets/images/launch_today_emerald_1798329330861.jpg';
import launchTodayStory from '../../assets/images/launch_today_story_v2_1798329346275.jpg';
import countdown24hrs from '../../assets/images/countdown_24hrs_1798329475838.jpg';
import countdown6hrs from '../../assets/images/countdown_6hrs_1798329476510.jpg';
import countdown1hr from '../../assets/images/countdown_1hr_1798329476909.jpg';
import nowLiveFlagshipPoster from '../../assets/images/now_live_flagship_poster_1798375813485.jpg';
import nowLiveSquarePoster from '../../assets/images/now_live_square_fullbleed_1798375863243.jpg';
import nowLiveStoryPoster from '../../assets/images/now_live_story_clean_1798375848498.jpg';

export interface ReadyLaunchFlyer {
  id: string;
  group: 'now_live' | 'countdown' | 'launch_day';
  title: string;
  format: string;
  filename: string;
  imageSrc: string;
  aspectClass: string;
  recommendedFor: string;
}

export const READY_LAUNCH_FLYERS: ReadyLaunchFlyer[] = [
  {
    id: 'nl-flagship',
    group: 'now_live',
    title: 'We Are Live: Here To Stay (Portrait)',
    format: '3:4 Portrait',
    filename: 'sticksmartix-we-are-live-portrait.jpg',
    imageSrc: nowLiveFlagshipPoster,
    aspectClass: 'aspect-[3/4]',
    recommendedFor: 'Instagram, Facebook, LinkedIn, WhatsApp broadcast',
  },
  {
    id: 'nl-square',
    group: 'now_live',
    title: 'Now Live: Here To Stay (Square)',
    format: '1:1 Square',
    filename: 'sticksmartix-now-live-square.jpg',
    imageSrc: nowLiveSquarePoster,
    aspectClass: 'aspect-square',
    recommendedFor: 'Instagram feed, WhatsApp groups, X',
  },
  {
    id: 'nl-story',
    group: 'now_live',
    title: 'Officially Live: Built To Grow (Story)',
    format: '9:16 Vertical',
    filename: 'sticksmartix-officially-live-story.jpg',
    imageSrc: nowLiveStoryPoster,
    aspectClass: 'aspect-[9/16]',
    recommendedFor: 'WhatsApp Status, IG Stories, TikTok',
  },
  {
    id: 'cd-24h',
    group: 'countdown',
    title: '24 Hours To Go',
    format: '1:1 Square',
    filename: 'sticksmartix-countdown-24hrs.jpg',
    imageSrc: countdown24hrs,
    aspectClass: 'aspect-square',
    recommendedFor: 'Instagram feed, WhatsApp groups, X',
  },
  {
    id: 'cd-6h',
    group: 'countdown',
    title: '06 Hours To Go',
    format: '3:4 Portrait',
    filename: 'sticksmartix-countdown-6hrs.jpg',
    imageSrc: countdown6hrs,
    aspectClass: 'aspect-[3/4]',
    recommendedFor: 'Instagram, Facebook, WhatsApp broadcast',
  },
  {
    id: 'cd-1h',
    group: 'countdown',
    title: '1 Hour To Go',
    format: '9:16 Vertical',
    filename: 'sticksmartix-countdown-1hr.jpg',
    imageSrc: countdown1hr,
    aspectClass: 'aspect-[9/16]',
    recommendedFor: 'WhatsApp Status, IG Stories, TikTok',
  },
  {
    id: 'ld-editorial',
    group: 'launch_day',
    title: 'Launch Day Editorial (12:30 PM)',
    format: '3:4 Portrait',
    filename: 'sticksmartix-launch-1230pm-editorial.jpg',
    imageSrc: launchTodayEditorial,
    aspectClass: 'aspect-[3/4]',
    recommendedFor: 'Instagram, Facebook, WhatsApp broadcast',
  },
  {
    id: 'ld-emerald',
    group: 'launch_day',
    title: 'Launch Day Countdown (12:30 PM)',
    format: '1:1 Square',
    filename: 'sticksmartix-launch-1230pm-square.jpg',
    imageSrc: launchTodayEmerald,
    aspectClass: 'aspect-square',
    recommendedFor: 'WhatsApp groups, X, Instagram feed',
  },
  {
    id: 'ld-story',
    group: 'launch_day',
    title: 'Launch Day Story (12:30 PM)',
    format: '9:16 Vertical',
    filename: 'sticksmartix-launch-1230pm-story.jpg',
    imageSrc: launchTodayStory,
    aspectClass: 'aspect-[9/16]',
    recommendedFor: 'WhatsApp Status, IG Stories, TikTok',
  },
];

export type SocialPlatformId = 'tiktok' | 'instagram' | 'twitter' | 'facebook' | 'youtube';

export type CreativeStyleId =
  | 'story_card_rocket'
  | 'teal_rocket_laptop'
  | 'highway_billboard'
  | 'illustrated_poster'
  | 'bold_yellow_billboard';

export interface PlatformCampaignSpec {
  id: SocialPlatformId;
  name: string;
  styleName: string;
  styleId: CreativeStyleId;
  formatLabel: string;
  aspectClass: string;
  exportWidth: number;
  exportHeight: number;
  imageSrc: string;
  secondaryImageSrc?: string;
  kicker: string;
  headlineLine1: string;
  headlineLine2: string;
  headlineLine3?: string;
  subheadline: string;
  ctaLabel: string;
  ribbonText: string;
  footerContact: string;
  footerWeb: string;
  comingHighlights: string[];
  howItWorks: { step: string; title: string; note: string }[];
  postTitle: string;
  postCaption: string;
  postDescription: string;
  postTags: string[];
}

export const LAUNCH_CAMPAIGN_SPECS: PlatformCampaignSpec[] = [
  {
    id: 'tiktok',
    name: 'TikTok',
    styleName: 'Layered 3D Story Flyer',
    styleId: 'story_card_rocket',
    formatLabel: 'Vertical Story / Reel · 9:16 (1080 × 1920)',
    aspectClass: 'aspect-[9/16]',
    exportWidth: 1080,
    exportHeight: 1920,
    imageSrc: tiktokRocketArt,
    kicker: 'Launching in days',
    headlineLine1: 'Boost Your',
    headlineLine2: 'Shop Profit',
    headlineLine3: 'Smartly',
    subheadline:
      'Track sales, deduct expenses live, and speak in Yoruba, Pidgin, or English so your records update effortlessly.',
    ctaLabel: 'LEARN MORE',
    ribbonText: '7-DAY FREE',
    footerContact: 'DM for early access',
    footerWeb: 'sticksmartix.app',
    comingHighlights: [
      'Voice notes: Yoruba, Pidgin & English',
      'Live cash balance & expense deduction',
      'Bar & pie chart profit analysis board',
    ],
    howItWorks: [
      { step: '01', title: 'Add goods once', note: 'Save cost & selling price.' },
      { step: '02', title: 'Speak or tap', note: 'Log sales & expenses fast.' },
      { step: '03', title: 'See true profit', note: 'Visual charts update live.' },
    ],
    postTitle: 'Boost your shop profit. Sticksmartix drops in a few days',
    postCaption:
      'Stop ending the day wondering where the cash went. Sticksmartix launches in a few days with voice notes in Yoruba, Pidgin, and English, automatic expense deduction, and clean bar & pie charts that show your exact profit in seconds. Free 7-day trial, no card required.',
    postDescription:
      'Vertical 3D story launch flyer for TikTok and Reels. Showcases the upcoming Sticksmartix features, a bold 7-day free trial callout, and a quick look at how business owners run sales, expenses, and profit tracking straight from their phone.',
    postTags: [
      '#Sticksmartix',
      '#NigerianBusiness',
      '#ShopOwnerTips',
      '#SmallBusinessNigeria',
      '#LagosBusiness',
      '#ProfitTracker',
      '#BookkeepingApp',
      '#LaunchingSoon',
    ],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    styleName: '3D Rocket Launch Poster',
    styleId: 'teal_rocket_laptop',
    formatLabel: 'Square Feed Post · 1:1 (1080 × 1080)',
    aspectClass: 'aspect-square',
    exportWidth: 1080,
    exportHeight: 1080,
    imageSrc: igRocketArt,
    kicker: 'Launching soon',
    headlineLine1: 'BLAST OFF',
    headlineLine2: 'TO PROFIT!',
    headlineLine3: '',
    subheadline: 'LAUNCH YOUR SHOP WITH VOICE NOTES, LIVE EXPENSES & CLEAR CHARTS',
    ctaLabel: 'Start 7-Day Trial',
    ribbonText: 'LAUNCHING SOON',
    footerContact: 'DM @sticksmartix',
    footerWeb: 'www.sticksmartix.app',
    comingHighlights: [
      'Voice note logger (Yoruba, Pidgin, English)',
      'Expenses deducted live from balance',
      'Bar & pie chart analysis board',
    ],
    howItWorks: [
      { step: '01', title: 'Stock your shelf', note: 'Add items and cost prices.' },
      { step: '02', title: 'Record sales', note: 'Tap or send a quick voice note.' },
      { step: '03', title: 'Watch profit grow', note: 'Check clear bar & pie charts.' },
    ],
    postTitle: 'Blast Off To Clear Shop Profits with Sticksmartix',
    postCaption:
      'Every sale counted. Every expense deducted. Every profit explained in simple bar and pie charts. Sticksmartix launches in a few days, built for real store owners who want speed and clarity without stress. Save this post and join Day 1 with a 7-day free trial.',
    postDescription:
      'High-impact 3D rocket launch flyer designed for Instagram feeds and launch announcements. Pairs bold mint-and-white typography with Sticksmartix branding to highlight what is launching and drive early sign-ups.',
    postTags: [
      '#Sticksmartix',
      '#SmartRetail',
      '#NaijaEntrepreneurs',
      '#InventoryApp',
      '#ShopOwnersNG',
      '#StartupLaunch',
      '#BusinessGrowth',
      '#ComingSoon',
    ],
  },
  {
    id: 'twitter',
    name: 'Twitter / X',
    styleName: 'Highway Billboard Mockup',
    styleId: 'highway_billboard',
    formatLabel: 'Outdoor Billboard Banner · 16:9 (1600 × 900)',
    aspectClass: 'aspect-[16/9]',
    exportWidth: 1600,
    exportHeight: 900,
    imageSrc: xBillboardPhoto,
    secondaryImageSrc: ytOwnerPortrait,
    kicker: 'Idle days end now',
    headlineLine1: 'RUN SMART.',
    headlineLine2: 'STICKSMARTIX',
    headlineLine3: 'PROFIT ENGINE',
    subheadline: 'Sales, expenses, credit & voice notes on one screen.',
    ctaLabel: '7-DAY FREE TRIAL',
    ribbonText: 'LAUNCHING IN DAYS',
    footerContact: 'No card needed to start',
    footerWeb: 'sticksmartix.app',
    comingHighlights: [
      'Real-time balance minus expenses',
      'Multilingual voice note recording',
      'Full profit & loss bar/pie charts',
    ],
    howItWorks: [
      { step: '01', title: 'Load stock', note: 'Add goods & unit costs once.' },
      { step: '02', title: 'Sell or speak', note: 'Log sales in 3 languages.' },
      { step: '03', title: 'Close sharp', note: 'Cash, transfer & profit synced.' },
    ],
    postTitle: 'Idle Days End Now. Sticksmartix Hits The Street Soon',
    postCaption:
      'Most shop owners know what they sold today. Fewer know what is actually left after goods cost and daily expenses. Sticksmartix puts your real profit on one sharp screen with voice notes in Yoruba, Pidgin, or English. Launching in a few days with a 7-day free trial.',
    postDescription:
      'Photorealistic city highway billboard mockup tailored for X (Twitter) launch announcements and pinned threads. Demands instant attention on the timeline with bold gold-and-dark outdoor advertising contrast.',
    postTags: [
      '#Sticksmartix',
      '#BuildInPublic',
      '#NaijaTech',
      '#SMEAfrica',
      '#RetailTech',
      '#LaunchingSoon',
    ],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    styleName: 'Illustrated Community Poster',
    styleId: 'illustrated_poster',
    formatLabel: 'Editorial Poster / Flyer · 4:3 (1200 × 900)',
    aspectClass: 'aspect-[4/3]',
    exportWidth: 1200,
    exportHeight: 900,
    imageSrc: fbPosterArt,
    kicker: 'Join our launch',
    headlineLine1: 'TOGETHER',
    headlineLine2: 'WE PROFIT',
    headlineLine3: '',
    subheadline:
      'Built for provision stores, mini-marts, pharmacies, and busy shops. Record sales, deduct expenses automatically, talk in Yoruba, Pidgin, or English, and see real profit clearly.',
    ctaLabel: 'Join Our Launch!',
    ribbonText: 'LAUNCHING SOON',
    footerContact: 'Works on phone, tablet & laptop',
    footerWeb: 'sticksmartix.app',
    comingHighlights: [
      'Easy for owners and shop staff',
      'Voice notes in Yoruba, Pidgin & English',
      'Clear bar & pie chart reports',
    ],
    howItWorks: [
      { step: '01', title: 'Set up shop', note: 'Add goods & invite staff.' },
      { step: '02', title: 'Log every move', note: 'Cash, transfer, POS & expenses.' },
      { step: '03', title: 'Review profit', note: 'Open simple charts anytime.' },
    ],
    postTitle: 'Together We Profit: Sticksmartix Launches In A Few Days',
    postCaption:
      'Running a shop takes real energy. Keeping track of sales, fuel, transport, credit customers, and remaining cash should be the easy part. Sticksmartix launches in a few days on phone, tablet, and computer, complete with voice note recording in Yoruba, Pidgin, or English. Follow our page so you catch the 7-day free trial on Day 1!',
    postDescription:
      'Warm illustrated community poster styled for Facebook Pages, local merchant groups, and WhatsApp broadcasts. Celebrates everyday shop owners and introduces Sticksmartix in friendly, approachable language.',
    postTags: [
      '#Sticksmartix',
      '#ShopOwnersNigeria',
      '#SupermarketLife',
      '#MarketTraders',
      '#SmallBusinessGrowth',
      '#DigitalBookkeeping',
      '#ComingSoon',
    ],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    styleName: 'Bold Promo Billboard Thumbnail',
    styleId: 'bold_yellow_billboard',
    formatLabel: 'Launch Thumbnail & Banner · 16:9 (1280 × 720)',
    aspectClass: 'aspect-[16/9]',
    exportWidth: 1280,
    exportHeight: 720,
    imageSrc: ytOwnerPortrait,
    secondaryImageSrc: tiktokRocketArt,
    kicker: 'Idle days end now',
    headlineLine1: 'GET SMART',
    headlineLine2: 'RUN YOUR',
    headlineLine3: 'SHOP RIGHT',
    subheadline: 'Voice Notes · Live Expenses · Real Profit Charts',
    ctaLabel: 'FULL DEMO COMING SOON',
    ribbonText: '7-DAY FREE TRIAL',
    footerContact: 'Launching in a few days',
    footerWeb: 'sticksmartix.app',
    comingHighlights: [
      'Live demo: Recording sales by voice',
      'Auto expense deduction from balance',
      'Reading profit bar & pie charts',
    ],
    howItWorks: [
      { step: '01', title: 'Watch setup', note: 'Add first products in 2 mins.' },
      { step: '02', title: 'Use voice note', note: 'Speak in Yoruba, Pidgin, English.' },
      { step: '03', title: 'Know profit', note: 'Track daily balance & losses.' },
    ],
    postTitle: 'Sticksmartix Launch Demo: Record Sales by Voice & Know Your True Profit',
    postCaption:
      'In a few days Sticksmartix goes live. Subscribe and turn on the bell so you catch the full walkthrough showing voice notes in Yoruba, Pidgin, and English, automatic expense deductions, customer credit tracking, and visual bar & pie profit charts.',
    postDescription:
      'Welcome to the Sticksmartix launch walkthrough. See how busy shop owners manage inventory, sales, daily expenses, and real profit from one clean dashboard on mobile, tablet, and desktop.\n\nComing in this video:\n01. Adding your stock and cost prices once\n02. Logging sales and expenses with voice notes (Yoruba, Pidgin, English)\n03. Live cash balance with automatic expense deduction\n04. Visual bar and pie chart profit analysis\n05. Starting your 7-day free trial (no card required)',
    postTags: [
      'Sticksmartix',
      'inventory management app',
      'small business Nigeria',
      'POS and expense tracker',
      'voice note sales app',
      'shop profit calculator',
      'retail business app',
      'product launch demo',
    ],
  },
];
