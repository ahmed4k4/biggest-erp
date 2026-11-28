/**
 * DictionaryShape — the *structure* of the dictionary, with every leaf as a
 * plain `string`.
 *
 * Keeping this in its own module breaks the circularity that arises when the
 * English object is both `as const` and annotated with a type derived from
 * itself. Now:
 *
 *   DictionaryShape  (this file)  ← structural contract
 *        ↑                         ↑
 *   en: DictionaryShape        ar: DictionaryShape
 *
 * Both locales are checked against the same keys, and neither is forced to
 * reproduce the other's string literals.
 */
export type DictionaryShape = {
  meta: {
    storeTitle: string;
    storeDescription: string;
    adminTitle: string;
  };
  common: {
    brand: string;
    tagline: string;
    skipToContent: string;
    loading: string;
    retry: string;
    close: string;
    cancel: string;
    confirm: string;
    save: string;
    search: string;
    searchPlaceholder: string;
    openMenu: string;
    closeMenu: string;
    language: string;
    theme: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
    egp: string;
    page: string;
    of: string;
    next: string;
    previous: string;
    more: string;
    all: string;
    none: string;
    optional: string;
    required: string;
  };
  nav: {
    shop: string;
    tailoring: string;
    shirts: string;
    outerwear: string;
    trousers: string;
    accessories: string;
    about: string;
    branches: string;
    design: string;
    account: string;
    bag: string;
  };
  store: {
    announcement: string;
    announcementSecondary: string;
    announcementThird: string;
    heroKicker: string;
    heroTitle: string;
    heroSubtitle: string;
    heroLede: string;
    heroPrimary: string;
    heroSecondary: string;
    heroScroll: string;
    categoriesTitle: string;
    categoriesKicker: string;
    railTitle: string;
    railKicker: string;
    railNote: string;
    railViewAll: string;
    manifestoKicker: string;
    manifestoTitle: string;
    manifestoBody: string;
    manifestoStat1: string;
    manifestoStat2: string;
    manifestoStat3: string;
    manifestoCta: string;
    footerNewsletter: string;
    footerNewsletterPlaceholder: string;
    footerNewsletterCta: string;
    footerShop: string;
    footerHouse: string;
    footerCare: string;
    footerShipping: string;
    footerSizing: string;
    footerCareers: string;
    footerContact: string;
    footerRights: string;
    footerMadeIn: string;
    productSizes: string;
    productColors: string;
    productSku: string;
    productAddToBag: string;
    productSoldOut: string;
    productNew: string;
    productLowStock: string;
    emptyRail: string;
    errorRail: string;
  };
  admin: {
    console: string;
    dashboard: string;
    inventory: string;
    products: string;
    sales: string;
    branches: string;
    staff: string;
    transfers: string;
    purchaseOrders: string;
    reports: string;
    settings: string;
    loggedInAs: string;
    signedInLabel: string;
    signOut: string;
    greeting: string;
    dashboardTitle: string;
    dashboardLede: string;
    rangeToday: string;
    rangeWeek: string;
    rangeMonth: string;
    kpiRevenue: string;
    kpiOrders: string;
    kpiAvgBasket: string;
    kpiLowStock: string;
    kpiRevenueDelta: string;
    recentActivity: string;
    recentActivityLede: string;
    colOrder: string;
    colBranch: string;
    colItems: string;
    colTotal: string;
    colStatus: string;
    colTime: string;
    statusCompleted: string;
    statusPending: string;
    statusRefunded: string;
    statusVoid: string;
    viewAll: string;
    emptyTable: string;
    dashboardShowData: string;
    dashboardShowSkeleton: string;
    dashboardShowTable: string;
    dashboardShowEmpty: string;
    notWired: string;
    loginTitle: string;
    loginLede: string;
    loginEmail: string;
    loginEmailPlaceholder: string;
    loginPassword: string;
    loginPasswordPlaceholder: string;
    loginRemember: string;
    loginSubmit: string;
    loginForgot: string;
    loginPlaceholderNote: string;
    loginBranch: string;
  };
  states: {
    emptyTitle: string;
    emptyBody: string;
    errorTitle: string;
    errorBody: string;
    offlineTitle: string;
    offlineBody: string;
    notFoundTitle: string;
    notFoundBody: string;
  };
  design: {
    title: string;
    lede: string;
    sections: {
      foundation: string;
      actions: string;
      inputs: string;
      display: string;
      overlays: string;
      data: string;
      feedback: string;
      motion: string;
      layout: string;
    };
  };
};
