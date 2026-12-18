export type ProductCategory = 'gear' | 'training';

export type PaymentProvider = 'stripe';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  categoryLabel: string;
  tag: string;
  priceUzs: number;
  priceUsd: number;
  originalPriceUzs?: number;
  originalPriceUsd?: number;
  discountPercent?: number;
  discountLabel?: string;
  isFootwear?: boolean;
  shortDescription: string;
  description: string;
  variants: string[];
  variantLabel: string;
  specs: string[];
  deliveryNote: string;
  imageUrl: string;
  inStock: boolean;
}

export interface CartItem {
  productId: string;
  variant: string;
  quantity: number;
}

export interface CustomerDetails {
  fullName: string;
  phone: string;
  email: string;
  address: string;
  comment?: string;
}

export interface PaymentProtocolStep {
  step: string;
  endpoint: string;
  status: 'verified' | 'rejected' | 'info';
  detail: string;
  timestamp: string;
}

export interface OrderLineItem {
  productId: string;
  sku: string;
  name: string;
  variant: string;
  quantity: number;
  unitPriceUzs: number;
  unitPriceUsd: number;
}

export type FulfillmentStatus = 'new' | 'processing' | 'completed';

export interface PaymentAuditEvent {
  id: string;
  sessionId: string;
  provider: PaymentProvider;
  providerLabel: string;
  outcome: 'declined' | 'cancelled';
  amountUzs: number;
  amountUsd: number;
  reason: string;
  timestamp: string;
}

export type SubscriptionTier = 'free' | 'pro' | 'vip';

export interface SubscriptionPlan {
  id: SubscriptionTier;
  sku: string;
  name: string;
  shortName: string;
  kicker: string;
  audience: string;
  priceUzs: number;
  priceUsd: number;
  billingPeriodLabel: string;
  summary: string;
  visitsLabel: string;
  trainerLabel: string;
  gymAccessLabel: string;
  groupRunsLabel: string;
  recoveryLabel: string;
  freezeLabel: string;
  features: string[];
}

export interface SubscriptionTransitionRecord {
  id: string;
  fromTier: SubscriptionTier | null;
  toTier: SubscriptionTier;
  trigger: 'trial_activation' | 'verified_payment' | 'demo_reset';
  timestamp: string;
  orderNumber?: string;
  providerLabel?: string;
  amountUzs?: number;
  amountUsd?: number;
  verificationMethod?: string;
}

export interface SubscriptionState {
  currentTier: SubscriptionTier;
  activePassCode: string;
  activatedAt: string;
  expiresAt: string | null;
  memberName: string;
  memberEmail: string | null;
  visitsRemainingLabel: string;
  trainerAssigned: string | null;
  history: SubscriptionTransitionRecord[];
}

export interface ConfirmedOrder {
  orderNumber: string;
  sessionId: string;
  provider: PaymentProvider;
  providerLabel: string;
  providerTransactionId: string;
  paymentStatus: 'paid';
  fulfillmentStatus?: FulfillmentStatus;
  currencyCharged: 'USD' | 'UZS';
  amountUzs: number;
  amountUsd: number;
  shippingUzs: number;
  shippingUsd: number;
  customer: CustomerDetails;
  items: OrderLineItem[];
  paidAt: string;
  verificationMethod: string;
  protocolTrace?: PaymentProtocolStep[];
  subscriptionUpgrade?: {
    fromTier: SubscriptionTier | null;
    toTier: SubscriptionTier;
    planName: string;
  };
}

export interface CheckoutSessionPayload {
  sessionId: string;
  provider: PaymentProvider;
  mode: 'live' | 'test' | 'unconfigured';
  checkoutUrl: string;
  stripeSessionId: string;
  amountUzs: number;
  amountTiyin: number;
  amountUsd: number;
  amountUsdCents: number;
  shippingUzs: number;
  shippingUsd: number;
  expiresAt: string;
}

export interface SupportMessage {
  role: 'user' | 'model';
  text: string;
}

export const HERO_IMAGE_URL =
  '/src/assets/images/hero_tempo_running_studio_1795094332128.jpg';

export const FREE_DELIVERY_THRESHOLD_UZS = 1_500_000;
export const STANDARD_SHIPPING_UZS = 45_000;
export const STANDARD_SHIPPING_USD = 4;

export const CATALOG: Product[] = [
  {
    id: 'boxing-gloves-membership',
    sku: 'TMP-TR-07',
    name: 'Абонемент на тренировки в перчатках',
    category: 'training',
    categoryLabel: 'Абонемент · Перчатки',
    tag: '12 занятий · 30 дней',
    priceUzs: 1_150_000,
    priceUsd: 90,
    shortDescription: 'Работа в перчатках на боксёрских мешках, лапах с тренером и постановка ударной техники.',
    description:
      'Месячный абонемент на 12 интенсивных тренировок по работе в перчатках: отработка серий на тяжёлых мешках, работа на лапах с тренером, развитие выносливости плечевого пояса и скорости. Бинты и клубные перчатки доступны в студии.',
    variants: ['Вечерняя группа (Пн/Ср/Пт)', 'Утренняя группа (Вт/Чт/Сб)'],
    variantLabel: 'Расписание',
    specs: [
      '12 тренировок по 60 минут в течение 30 дней',
      'Работа на тяжёлых мешках и на лапах с инструктором',
      'Боксёрские перчатки и бинты выдаются при необходимости',
      'Заморозка абонемента до 7 дней',
    ],
    deliveryNote: 'Цифровой пропуск и расписание занятий приходят на email сразу после оплаты.',
    imageUrl: '/src/assets/images/service_boxing_gloves_membership_1797598745558.jpg',
    inStock: true,
  },
  {
    id: 'club-unlimited-30',
    sku: 'TMP-CL-05',
    name: 'Абонемент на уроки самозащиты',
    category: 'training',
    categoryLabel: 'Самозащита',
    tag: '12 занятий · 30 дней',
    priceUzs: 950_000,
    priceUsd: 75,
    shortDescription: 'Практический курс самообороны в студии: постановка стойки, освобождение от захватов и работа на лапах.',
    description:
      'Месячный абонемент на 12 занятий по прикладной самозащите в мини-группах до 8 человек. Отработка контроля дистанции, безопасных падений, освобождения от захватов и реакции в стрессовых ситуациях под руководством инструктора.',
    variants: ['Вечерняя группа (Вт/Чт/Сб)', 'Утренняя группа (Пн/Ср/Пт)'],
    variantLabel: 'Расписание',
    specs: [
      '12 практических занятий по 75 минут за 30 дней',
      'Мини-группы до 8 человек, уровень — с нуля и выше',
      'Защитная экипировка и тренировочные лапы предоставляются',
      'Заморозка абонемента до 7 дней',
    ],
    deliveryNote: 'Цифровой пропуск и расписание занятий приходят на email сразу после оплаты.',
    imageUrl: '/src/assets/images/service_self_defense_lessons_1795966309422.jpg',
    inStock: true,
  },
  {
    id: 'personal-10k-pack',
    sku: 'TMP-TR-06',
    name: 'Пакет тренировок на физическую силу',
    category: 'training',
    categoryLabel: 'Тренировки',
    tag: '8 сессий',
    priceUzs: 1_780_000,
    priceUsd: 140,
    shortDescription: 'Индивидуальная силовая программа и 8 очных тренировок в зале с персональным тренером.',
    description:
      'Программа для системного роста базовой и функциональной физической силы. Включает стартовое тестирование, постановку техники работы со свободными весами, прогрессию нагрузок на 6 недель и 8 тренировок с тренером в студии.',
    variants: ['Утренние слоты (07:00–10:00)', 'Вечерние слоты (18:00–21:00)'],
    variantLabel: 'Время занятий',
    specs: [
      '8 персональных силовых тренировок по 60 минут',
      'Постановка техники базовых упражнений со штангой и гирями',
      'Индивидуальный план прогрессии рабочих весов',
      'Срок использования пакета: 60 дней',
    ],
    deliveryNote: 'Тренер связывается в течение 2 часов после подтверждения оплаты.',
    imageUrl: '/src/assets/images/service_strength_training_pack_1795966102435.jpg',
    inStock: true,
  },
  {
    id: 'tempo-carbon-pro',
    sku: 'TMP-SH-01',
    name: 'Кроссовки Tempo Carbon Pro',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'В наличии',
    priceUzs: 1_533_000,
    priceUsd: 120,
    originalPriceUzs: 2_100_000,
    originalPriceUsd: 165,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Темповые беговые кроссовки с полноразмерной карбоновой пластиной и пеной PEBA.',
    description:
      'Созданы для скоростных работ и стартов от 10 км до марафона. Карбоновая пластина стабилизирует перекат, а верх из инженерной сетки обеспечивает вентиляцию при жаркой погоде в Ташкенте.',
    variants: ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 212 г (EU 42)',
      'Перепад пятка-носок: 8 мм',
      'Покрытие: асфальт, манеж',
      'Ресурс пены: до 550 км',
    ],
    deliveryNote: 'Бесплатная курьерская доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_carbon_running_shoe_1795094332731.jpg',
    inStock: true,
  },
  {
    id: 'tempo-glide-daily',
    sku: 'TMP-SH-02',
    name: 'Кроссовки Tempo Glide Daily',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'Ежедневный бег',
    priceUzs: 1_160_700,
    priceUsd: 91,
    originalPriceUzs: 1_590_000,
    originalPriceUsd: 125,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Мягкие тренировочные кроссовки с двойной амортизацией для ежедневных пробежек по асфальту.',
    description:
      'Универсальная пара на каждый день для восстановительного бега, объёмных тренировок и длительной ходьбы. Двухслойная пена смягчает ударную нагрузку на суставы, а дышащий верх фиксирует стопу без лишнего давления.',
    variants: ['EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 248 г (EU 42)',
      'Перепад пятка-носок: 10 мм',
      'Покрытие: асфальт, парковые дорожки, беговая дорожка',
      'Ресурс пены: до 750 км',
    ],
    deliveryNote: 'Курьерская доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_tempo_glide_daily_shoe_1795966409995.jpg',
    inStock: true,
  },
  {
    id: 'tempo-trail-grip',
    sku: 'TMP-SH-03',
    name: 'Кроссовки Tempo Trail Grip X',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'Трейл и грунт',
    priceUzs: 1_350_500,
    priceUsd: 106,
    originalPriceUzs: 1_850_000,
    originalPriceUsd: 145,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Трейловые кроссовки с протектором 4,5 мм, усиленным носком и влагостойким верхом Ripstop.',
    description:
      'Созданы для бега по грунту, горным тропам Чимгана и пересечённой местности. Цепкая резиновая подмётка уверенно держит на камнях и сыпучем склоне, а защитная пластина в подошве предохраняет стопу от острых камней.',
    variants: ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44', 'EU 45'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 278 г (EU 42)',
      'Глубина шипов протектора: 4,5 мм',
      'Верх: износостойкий Ripstop + защитный бампер мыска',
      'Покрытие: грунт, горные тропы, мокрый камень',
    ],
    deliveryNote: 'Курьерская доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_tempo_trail_grip_shoe_1795966410443.jpg',
    inStock: true,
  },
  {
    id: 'tempo-lift-studio',
    sku: 'TMP-SH-04',
    name: 'Кроссовки Tempo Lift Studio',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'Зал и сила',
    priceUzs: 1_036_600,
    priceUsd: 82,
    originalPriceUzs: 1_420_000,
    originalPriceUsd: 112,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Устойчивые кроссовки для тренажёрного зала с плоской каучуковой подошвой и фиксатором пятки.',
    description:
      'Разработаны для силовых тренировок со свободными весами, приседаний, тяг и функционального тренинга. Плотная несжимаемая пятка с титановым стабилизатором даёт максимальную опору, а гибкий носок комфортен для выпадов и прыжков.',
    variants: ['EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 295 г (EU 42)',
      'Перепад пятка-носок: 4 мм (плоская опора)',
      'Подмётка: цепкий натуральный каучук Gum Rubber',
      'Назначение: силовой зал, штанга, функциональные тренировки',
    ],
    deliveryNote: 'Доставка по Ташкенту 24 часа, примерка и обмен размера в течение 14 дней.',
    imageUrl: '/src/assets/images/product_tempo_lift_studio_shoe_1795966409499.jpg',
    inStock: true,
  },
  {
    id: 'tempo-sprint-track',
    sku: 'TMP-SH-05',
    name: 'Кроссовки Tempo Sprint Spike X',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'Спринт и манеж',
    priceUzs: 1_445_400,
    priceUsd: 113,
    originalPriceUzs: 1_980_000,
    originalPriceUsd: 155,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Лёгкие скоростные кроссовки с жёсткой передней вставкой для интервальных работ и манежа.',
    description:
      'Созданы для ускорений, отрезков 200–1000 м и темповых тренировок на стадионе и в манеже. Передняя амортизирующая капсула и упругий каркас обеспечивают резкий отрыв от покрытия.',
    variants: ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 198 г (EU 42)',
      'Перепад пятка-носок: 6 мм',
      'Покрытие: беговая дорожка стадиона, манеж, ровный асфальт',
      'Фиксация: асимметричная шнуровка и пяточный каркас',
    ],
    deliveryNote: 'Курьерская доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_tempo_sprint_track_shoe_1797598519356.jpg',
    inStock: true,
  },
  {
    id: 'tempo-cloud-recovery',
    sku: 'TMP-SH-06',
    name: 'Кроссовки Tempo Cloud Recovery',
    category: 'gear',
    categoryLabel: 'Обувь',
    tag: 'Комфорт и зал',
    priceUzs: 1_204_500,
    priceUsd: 95,
    originalPriceUzs: 1_650_000,
    originalPriceUsd: 130,
    discountPercent: 27,
    discountLabel: 'Новогодняя скидка −27%',
    isFootwear: true,
    shortDescription: 'Дышащие вязаные кроссовки с увеличенной мягкой подошвой для восстановительного бега и зала.',
    description:
      'Бесшовный трикотажный верх облегает стопу как носок, а многослойная амортизирующая платформа снижает ударную нагрузку после тяжёлых тренировок и на длительной ходьбе.',
    variants: ['EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
    variantLabel: 'Размер',
    specs: [
      'Вес: 256 г (EU 42)',
      'Перепад пятка-носок: 9 мм',
      'Верх: дышащий 3D-трикотаж без внутренних швов',
      'Назначение: зал, кардио, восстановительный бег и каждый день',
    ],
    deliveryNote: 'Курьерская доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_tempo_cloud_recovery_shoe_1797598518977.jpg',
    inStock: true,
  },
  {
    id: 'aero-dry-kit',
    sku: 'TMP-AP-02',
    name: 'Комплект Aero Dry Mesh',
    category: 'gear',
    categoryLabel: 'Экипировка',
    tag: 'Новая серия',
    priceUzs: 1_080_000,
    priceUsd: 85,
    shortDescription: 'Футболка и беговые шорты из ультралёгкой влагоотводящей микросетки.',
    description:
      'Сбалансированный тренировочный комплект с плоскими антифрикционными швами и светоотражающими акцентами. Быстро сохнет, не прилипает к коже на интервальных тренировках.',
    variants: ['S', 'M', 'L', 'XL'],
    variantLabel: 'Размер',
    specs: [
      'Состав: 88% переработанный полиэстер, 12% эластан',
      'Плотность ткани: 118 г/м²',
      'Карман на молнии для ключей и геля',
      'Машинная стирка при 30 °C',
    ],
    deliveryNote: 'Доставка по Ташкенту 24 часа, обмен размера в течение 14 дней.',
    imageUrl: '/src/assets/images/product_aero_apparel_kit_1795094331319.jpg',
    inStock: true,
  },
  {
    id: 'tempo-pro-compression-set',
    sku: 'TMP-AP-03',
    name: 'Комплект Tempo Pro Compression Logo',
    category: 'gear',
    categoryLabel: 'Одежда с логотипом',
    tag: 'Для зала',
    priceUzs: 1_190_000,
    priceUsd: 94,
    shortDescription: 'Компрессионная футболка и тренировочные шорты с фирменным вышитым логотипом TEMPO SPORT.',
    description:
      'Плотный эластичный трикотаж поддерживает мышцы при силовых и функциональных тренировках в зале, отводит влагу и сохраняет форму после многократных стирок. Контрастные логотипы TEMPO SPORT нанесены на груди и бедре.',
    variants: ['S', 'M', 'L', 'XL', 'XXL'],
    variantLabel: 'Размер',
    specs: [
      'Комплект: компрессионная футболка + шорты на кулиске',
      'Состав: 82% нейлон, 18% спандекс (210 г/м²)',
      'Логотип TEMPO SPORT на груди и на шортах',
      'Плоские швы и карманы на молнии',
    ],
    deliveryNote: 'Доставка по Ташкенту 24 часа, примерка и обмен размера в течение 14 дней.',
    imageUrl: '/src/assets/images/product_tempo_pro_compression_set_1797598519164.jpg',
    inStock: true,
  },
  {
    id: 'tempo-tech-tracksuit-set',
    sku: 'TMP-AP-04',
    name: 'Костюм Tempo Tech Track Logo',
    category: 'gear',
    categoryLabel: 'Одежда с логотипом',
    tag: 'Зал и разминка',
    priceUzs: 1_680_000,
    priceUsd: 132,
    shortDescription: 'Кофта-лонгслив на полумолнии и зауженные джоггеры со светоотражающим логотипом TEMPO SPORT.',
    description:
      'Универсальный тренировочный костюм для зала, разминки и дороги на тренировку. Эластичная влагоотводящая ткань не сковывает при приседаниях и выпадах, а светоотражающий логотип TEMPO SPORT и полоса на рукаве подчёркивают командный стиль.',
    variants: ['S', 'M', 'L', 'XL'],
    variantLabel: 'Размер',
    specs: [
      'Комплект: топ на 1/4 молнии + тренировочные джоггеры',
      'Детали: логотип TEMPO SPORT на груди, рукаве и брюках',
      'Боковые карманы на скрытой молнии для телефона и карты клуба',
      'Эластичный пояс и манжеты с вентиляционными вставками',
    ],
    deliveryNote: 'Бесплатная доставка по Ташкенту за 24 часа и примерка перед выкупом.',
    imageUrl: '/src/assets/images/product_tempo_tech_tracksuit_set_1797598520432.jpg',
    inStock: true,
  },
  {
    id: 'nomad-backpack-28',
    sku: 'TMP-BG-03',
    name: 'Рюкзак Nomad 28L',
    category: 'gear',
    categoryLabel: 'Снаряжение',
    tag: 'В наличии',
    priceUzs: 1_210_000,
    priceUsd: 95,
    shortDescription: 'Водозащитный спортивный рюкзак с вентилируемым отсеком для обуви и ноутбука.',
    description:
      'Спроектирован для формата «офис → тренировка». Нижний изолированный карман вмещает пару кроссовок до 46 размера, а мягкий отсек защищает ноутбук до 16 дюймов.',
    variants: ['Обсидиан / 28L'],
    variantLabel: 'Исполнение',
    specs: [
      'Ткань: баллистический нейлон 840D с DWR-пропиткой',
      'Молнии: влагозащитные YKK AquaGuard',
      'Отсек для обуви и влажной формы',
      'Вес: 980 г',
    ],
    deliveryNote: 'Гарантия на фурнитуру и швы 12 месяцев.',
    imageUrl: '/src/assets/images/product_nomad_sport_backpack_1795094330949.jpg',
    inStock: true,
  },
  {
    id: 'tempo-gym-barrel-38',
    sku: 'TMP-BG-04',
    name: 'Сумка-дафл Tempo Gym Barrel 38L',
    category: 'gear',
    categoryLabel: 'Сумки для зала',
    tag: 'Для зала · 38L',
    priceUzs: 1_390_000,
    priceUsd: 109,
    shortDescription: 'Вместительная цилиндрическая сумка для зала с отдельным вентилируемым отсеком под кроссовки.',
    description:
      'Создана специально для регулярных визитов в тренажёрный зал: боковой отсек с люверсами изолирует обувь от чистой формы, металлическая фурнитура выдерживает тяжёлую экипировку, а широкая лямка с мягкой накладкой не давит на плечо.',
    variants: ['Матовый чёрный / 38L'],
    variantLabel: 'Исполнение',
    specs: [
      'Объём: 38 л (помещается в стандартный шкафчик зала)',
      'Материал: баллистический нейлон 1000D с водоотталкивающим слоем',
      'Отдельный торцевой отсек для кроссовок с вентиляцией',
      'Анодированные карабины и фирменный патч TEMPO',
    ],
    deliveryNote: 'Доставка по Ташкенту 24 часа, официальная гарантия 12 месяцев.',
    imageUrl: '/src/assets/images/product_tempo_duffel_gym_bag_1797598520733.jpg',
    inStock: true,
  },
  {
    id: 'tempo-urban-sling-24',
    sku: 'TMP-BG-05',
    name: 'Спортивная сумка Tempo Urban Sling 24L',
    category: 'gear',
    categoryLabel: 'Сумки для зала',
    tag: 'Компактная · 24L',
    priceUzs: 1_120_000,
    priceUsd: 88,
    shortDescription: 'Лёгкая влагостойкая сумка для зала с внешним карманом под шейкер или бутылку и органайзером.',
    description:
      'Компактная сумка на каждый день, когда в зал нужно взять форму, полотенце, перчатки и бутылку воды. Матовый влагозащитный нейлон в цвете тёмно-синего сланца легко очищается, а внутренний карман на молнии защищает влажные вещи.',
    variants: ['Тёмно-синий сланец / 24L'],
    variantLabel: 'Исполнение',
    specs: [
      'Объём: 24 л · вес 690 г',
      'Внешний боковой рукав для бутылки или шейкера',
      'Водонепроницаемый карман для влажной формы и полотенца',
      'Съёмный плечевой ремень и светоотражающие вставки',
    ],
    deliveryNote: 'Доставка по Ташкенту 24 часа, гарантия на швы и молнии 12 месяцев.',
    imageUrl: '/src/assets/images/product_tempo_weekender_sling_bag_1797598520802.jpg',
    inStock: true,
  },
];

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free',
    sku: 'TMP-SUB-FREE',
    name: 'Free · Пробный вход',
    shortName: 'Free',
    kicker: '01 · Одноразовый вход',
    audience: 'Для первого знакомства со студией и залом',
    priceUzs: 0,
    priceUsd: 0,
    billingPeriodLabel: '1 пробный визит',
    summary:
      'Разовый гостевой пропуск в тренажёрный зал TEMPO SPORT для оценки оборудования, дорожек и атмосферы клуба.',
    visitsLabel: '1 разовый вход (до 120 мин)',
    trainerLabel: 'Без тренера',
    gymAccessLabel: 'Зал, дорожки, раздевалка и душ',
    groupRunsLabel: '1 ознакомительная пробежка',
    recoveryLabel: 'Только душевая и полотенце',
    freezeLabel: 'Недоступна',
    features: [
      '1 одноразовый пробный вход в зал',
      'Доступ к тренажёрам и механическим дорожкам',
      'Вводный инструктаж по технике безопасности',
      'Полотенце и цифровой гостевой QR-пропуск',
    ],
  },
  {
    id: 'pro',
    sku: 'TMP-SUB-PRO',
    name: 'Pro · Месячный пропуск',
    shortName: 'Pro',
    kicker: '02 · Безлимит на месяц',
    audience: 'Для регулярных самостоятельных тренировок',
    priceUzs: 950_000,
    priceUsd: 75,
    billingPeriodLabel: '30 дней · без тренера',
    summary:
      'Безлимитный месячный абонемент на посещение зала и беговых зон без персонального тренера.',
    visitsLabel: 'Безлимит на 30 дней (06:30–22:30)',
    trainerLabel: 'Без тренера (самостоятельно)',
    gymAccessLabel: 'Все зоны зала, кардио и дорожки',
    groupRunsLabel: '3 групповые пробежки в неделю',
    recoveryLabel: 'Сауна и зона восстановления',
    freezeLabel: 'Заморозка до 7 дней',
    features: [
      'Безлимитный пропуск в зал на 30 дней',
      'Самостоятельные тренировки без ограничений по времени',
      '3 групповые беговые сессии клуба в неделю',
      'Сауна, зона растяжки и заморозка до 7 дней',
    ],
  },
  {
    id: 'vip',
    sku: 'TMP-SUB-VIP',
    name: 'VIP · Зал + Личный тренер',
    shortName: 'VIP',
    kicker: '03 · Месяц с тренером',
    audience: 'Для системного результата с персональным наставником',
    priceUzs: 2_450_000,
    priceUsd: 195,
    billingPeriodLabel: '30 дней · + личный тренер',
    summary:
      'Максимальный месячный тариф: полный доступ в зал плюс индивидуальный тренер, план прогрессии и контроль техники.',
    visitsLabel: 'Безлимит 30 дней + приоритет слотов',
    trainerLabel: 'Индивидуальный тренер (12 сессий/мес)',
    gymAccessLabel: 'Полный доступ + личный шкафчик',
    groupRunsLabel: 'Все пробежки + видеоразбор шага',
    recoveryLabel: 'Сауна, перкуссионное восстановление',
    freezeLabel: 'Заморозка до 14 дней',
    features: [
      'Всё из тарифа Pro на 30 дней без ограничений',
      '12 индивидуальных тренировок с личным тренером',
      'Персональный план нагрузок, пульсовые зоны и чат',
      'Личный шкафчик, видеоразбор техники и заморозка 14 дней',
    ],
  },
];

export const SUBSCRIPTION_TIER_ORDER: Record<SubscriptionTier, number> = {
  free: 0,
  pro: 1,
  vip: 2,
};

export function getSubscriptionPlan(tier: SubscriptionTier): SubscriptionPlan {
  return SUBSCRIPTION_PLANS.find((p) => p.id === tier) || SUBSCRIPTION_PLANS[0];
}

export const BUSINESS_INFO = {
  brand: 'TEMPO SPORT',
  city: 'Ташкент',
  address: 'ул. Шахрисабз, 24, БЦ Orient Sport, 1 этаж, Ташкент',
  hours: 'Пн–Пт 06:30–22:30, Сб–Вс 08:00–21:00',
  phone: '+998 71 200 48 90',
  email: 'support@temposport.uz',
  deliveryRules:
    'Доставка по Ташкенту за 24 часа — 45 000 UZS ($4), бесплатно при заказе от 1 500 000 UZS. Доставка по регионам Узбекистана (Самарканд, Бухара, Фергана и др.) — 2–4 рабочих дня. Абонементы и тренировочные пакеты активируются мгновенно без стоимости доставки.',
  returnPolicy:
    'Возврат и обмен экипировки возможен в течение 14 дней при сохранении товарного вида и бирок. Для кроссовок доступна примерка в студии или при курьерской доставке. Клубный абонемент можно заморозить на срок до 7 дней (Pro) или до 14 дней (VIP).',
  sizingAdvice:
    'Все кроссовки Tempo (Carbon Pro, Glide Daily, Trail Grip X, Lift Studio, Sprint Spike X, Cloud Recovery) идут размер в размер (EU). Для длительных пробежек от 15 км и трейлов рекомендуем брать на полразмера больше (запас 5–7 мм по стельке), а для силовых тренировок в Lift Studio — точный размер для плотной фиксации стопы. Одежда Aero Dry, Pro Compression Logo и Tech Track Logo имеет спортивную посадку: между размерами лучше выбрать больший.',
  paymentRules:
    'Принимаем оплату банковскими картами Visa, Mastercard, Apple Pay и Google Pay через официальную защищённую страницу Stripe Checkout (списание в USD с отображением цены в UZS и USD). Данные карты вводятся только на стороне Stripe и не передаются на сервер магазина. Неоплаченные или отменённые попытки не сохраняются и не меняют тариф.',
};

export function formatUzs(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} UZS`;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US')}`;
}

export function calculateCartTotals(items: CartItem[]): {
  subtotalUzs: number;
  subtotalUsd: number;
  savingsUzs: number;
  savingsUsd: number;
  shippingUzs: number;
  shippingUsd: number;
  totalUzs: number;
  totalUsd: number;
  hasPhysicalItems: boolean;
} {
  let subtotalUzs = 0;
  let subtotalUsd = 0;
  let savingsUzs = 0;
  let savingsUsd = 0;
  let hasPhysicalItems = false;

  for (const item of items) {
    const product = CATALOG.find((p) => p.id === item.productId);
    if (!product || item.quantity <= 0) continue;
    subtotalUzs += product.priceUzs * item.quantity;
    subtotalUsd += product.priceUsd * item.quantity;
    if (product.originalPriceUzs && product.originalPriceUzs > product.priceUzs) {
      savingsUzs += (product.originalPriceUzs - product.priceUzs) * item.quantity;
    }
    if (product.originalPriceUsd && product.originalPriceUsd > product.priceUsd) {
      savingsUsd += (product.originalPriceUsd - product.priceUsd) * item.quantity;
    }
    if (product.category === 'gear') {
      hasPhysicalItems = true;
    }
  }

  const qualifiesFreeShipping =
    !hasPhysicalItems || subtotalUzs === 0 || subtotalUzs >= FREE_DELIVERY_THRESHOLD_UZS;
  const shippingUzs = qualifiesFreeShipping ? 0 : STANDARD_SHIPPING_UZS;
  const shippingUsd = qualifiesFreeShipping ? 0 : STANDARD_SHIPPING_USD;

  return {
    subtotalUzs,
    subtotalUsd,
    savingsUzs,
    savingsUsd,
    shippingUzs,
    shippingUsd,
    totalUzs: subtotalUzs + shippingUzs,
    totalUsd: subtotalUsd + shippingUsd,
    hasPhysicalItems,
  };
}
