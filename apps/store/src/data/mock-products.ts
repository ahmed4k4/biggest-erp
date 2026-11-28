/**
 * Mock catalogue for the phase-1 storefront.
 *
 * Twelve products, written the way the buying team would write them: real
 * fabric names, real Egyptian pricing, real size curves. Nothing here calls an
 * API — it is the fixture the home page and the design page render against
 * until services/api is live.
 *
 * Images: there is no photography yet, so each product declares a *block*
 * tone (ink / sand / paper / line). The card renders a solid field with the
 * product name set over it, which is a deliberate editorial placeholder rather
 * than a grey box.
 */
import type { Category, Product, Size } from "@biggest/core";

export type MockColorway = {
  key: string;
  nameAr: string;
  nameEn: string;
  /** Swatch value. Hex is allowed here: it describes a dye, not a token. */
  hex: string;
};

export type MockProduct = {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  category: Category;
  categoryAr: string;
  categoryEn: string;
  price: number;
  compareAtPrice?: number;
  tone: "ink" | "sand" | "paper" | "line";
  sizes: Size[];
  colorways: MockColorway[];
  isNew?: boolean;
  soldOut?: boolean;
  lowStock?: boolean;
  /** Short editorial line used on hover / in the rail. */
  noteAr: string;
  noteEn: string;
};

const WOOL_INK: MockColorway = {
  key: "ink",
  nameAr: "أسود مطفي",
  nameEn: "Matte Ink",
  hex: "#101014",
};
const SAND: MockColorway = { key: "sand", nameAr: "رملي", nameEn: "Sand", hex: "#E3DAC9" };
const CHALK: MockColorway = { key: "chalk", nameAr: "طباشيري", nameEn: "Chalk", hex: "#F5F1E8" };
const GREY: MockColorway = {
  key: "graphite",
  nameAr: "رمادي جرافيت",
  nameEn: "Graphite",
  hex: "#4A4A52",
};
const OLIVE: MockColorway = { key: "olive", nameAr: "زيتوني", nameEn: "Olive", hex: "#5A5A3C" };
const NIGHT: MockColorway = {
  key: "night",
  nameAr: "كحلي ليلي",
  nameEn: "Night Navy",
  hex: "#1C2333",
};

const SUIT_SIZES: Size[] = ["S", "M", "L", "XL", "XXL"];
const SHIRT_SIZES: Size[] = ["S", "M", "L", "XL"];
const WAIST_SIZES: Size[] = ["W30xL32", "W32xL32", "W34xL32", "W36xL32", "W38xL32"];
const ONE_SIZE: Size[] = ["M"];

export const mockProducts: readonly MockProduct[] = [
  {
    id: "p-01",
    slug: "suit-two-button-wool-ink",
    nameAr: "بدلة رجلين صوف إيطالي",
    nameEn: "Two-Button Wool Suit",
    category: "tailoring",
    categoryAr: "بدل",
    categoryEn: "Tailoring",
    price: 8950,
    compareAtPrice: 11400,
    tone: "ink",
    sizes: SUIT_SIZES,
    colorways: [WOOL_INK, GREY],
    isNew: true,
    noteAr: "صوف بييلا ١٣٠ جرام، كتف مبطّن خفيف",
    noteEn: "Biella wool, 130s, soft-padded shoulder",
  },
  {
    id: "p-02",
    slug: "dinner-jacket-peak-lapel",
    nameAr: "جاكيت سهرة بياقة قمة",
    nameEn: "Peak-Lapel Dinner Jacket",
    category: "tailoring",
    categoryAr: "بدل",
    categoryEn: "Tailoring",
    price: 6400,
    tone: "line",
    sizes: SUIT_SIZES,
    colorways: [WOOL_INK, NIGHT],
    noteAr: "ساتان مطفي على الياقة، قماش معالج",
    noteEn: "Matte satin lapel, finished cloth",
  },
  {
    id: "p-03",
    slug: "oxford-shirt-chalk",
    nameAr: "قميص أوكسفورد أبيض",
    nameEn: "Oxford Shirt",
    category: "shirts",
    categoryAr: "قمصان",
    categoryEn: "Shirts",
    price: 1250,
    tone: "paper",
    sizes: SHIRT_SIZES,
    colorways: [CHALK, SAND],
    isNew: true,
    noteAr: "قطن مصري ١٠٠٪، ياقة بوتون داون",
    noteEn: "100% Egyptian cotton, button-down collar",
  },
  {
    id: "p-04",
    slug: "merino-polo-night",
    nameAr: "بولو ميرينو كحلي",
    nameEn: "Merino Polo",
    category: "shirts",
    categoryAr: "قمصان",
    categoryEn: "Shirts",
    price: 1850,
    tone: "line",
    sizes: SHIRT_SIZES,
    colorways: [NIGHT, GREY],
    lowStock: true,
    noteAr: "ميرينو ١٤ ميكرون، بلا وبر",
    noteEn: "14-micron merino, no itch",
  },
  {
    id: "p-05",
    slug: "overshirt-cotton-twill-sand",
    nameAr: "قميص خارجي تويل",
    nameEn: "Cotton Twill Overshirt",
    category: "outerwear",
    categoryAr: "جاكيتات",
    categoryEn: "Outerwear",
    price: 2950,
    tone: "sand",
    sizes: ["S", "M", "L", "XL", "XXL"],
    colorways: [SAND, OLIVE],
    isNew: true,
    noteAr: "تويل قطني مغسول، حبّات كبيرة",
    noteEn: "Washed cotton twill, oversized fit",
  },
  {
    id: "p-06",
    slug: "field-jacket-olive",
    nameAr: "جاكيت فيلد زيتوني",
    nameEn: "Field Jacket",
    category: "outerwear",
    categoryAr: "جاكيتات",
    categoryEn: "Outerwear",
    price: 4200,
    tone: "ink",
    sizes: ["S", "M", "L", "XL"],
    colorways: [OLIVE, WOOL_INK],
    lowStock: true,
    noteAr: "قطن مقاوم للماء، أربعة جيوب",
    noteEn: "Water-resistant cotton, four-pocket",
  },
  {
    id: "p-07",
    slug: "wool-overcoat-graphite",
    nameAr: "معطف صوف طويل",
    nameEn: "Wool Overcoat",
    category: "outerwear",
    categoryAr: "جاكيتات",
    categoryEn: "Outerwear",
    price: 7800,
    compareAtPrice: 9200,
    tone: "sand",
    sizes: ["M", "L", "XL", "XXL"],
    colorways: [GREY, NIGHT],
    noteAr: "صوف ٨٠٪ خلطة، بطانة حرير",
    noteEn: "80% wool blend, silk lining",
  },
  {
    id: "p-08",
    slug: "pleated-trouser-ink",
    nameAr: "بنطلون بليسيه أسود",
    nameEn: "Pleated Trouser",
    category: "trousers",
    categoryAr: "بناطيل",
    categoryEn: "Trousers",
    price: 1650,
    tone: "line",
    sizes: WAIST_SIZES,
    colorways: [WOOL_INK, GREY],
    noteAr: "ثنية أمامية واحدة، قصة مستقيمة",
    noteEn: "Single front pleat, straight leg",
  },
  {
    id: "p-09",
    slug: "five-pocket-corduroy-sand",
    nameAr: "بنطلون كوردروي خمسة جيوب",
    nameEn: "Five-Pocket Corduroy",
    category: "trousers",
    categoryAr: "بناطيل",
    categoryEn: "Trousers",
    price: 1450,
    tone: "sand",
    sizes: WAIST_SIZES,
    colorways: [SAND, OLIVE],
    isNew: true,
    noteAr: "كوردروي قطن ٨ حبّات، قصة مريحة",
    noteEn: "8-wale cotton corduroy, relaxed",
  },
  {
    id: "p-10",
    slug: "leather-belt-ink",
    nameAr: "حزام جلد طبيعي",
    nameEn: "Full-Grain Leather Belt",
    category: "accessories",
    categoryAr: "إكسسوارات",
    categoryEn: "Accessories",
    price: 890,
    tone: "ink",
    sizes: ONE_SIZE,
    colorways: [WOOL_INK],
    noteAr: "جلد كامل الحبيبات، إبزيم مطفي",
    noteEn: "Full-grain leather, matte buckle",
  },
  {
    id: "p-11",
    slug: "silk-tie-navy",
    nameAr: "كرافة حرير كحلي",
    nameEn: "Silk Tie",
    category: "accessories",
    categoryAr: "إكسسوارات",
    categoryEn: "Accessories",
    price: 650,
    tone: "line",
    sizes: ONE_SIZE,
    colorways: [NIGHT, CHALK],
    noteAr: "حرير مطبوع بحرفية، عرض ٨ سم",
    noteEn: "Hand-finished silk, 8 cm blade",
  },
  {
    id: "p-12",
    slug: "cashmere-scarf-chalk",
    nameAr: "سكارف كشمير",
    nameEn: "Cashmere Scarf",
    category: "accessories",
    categoryAr: "إكسسوارات",
    categoryEn: "Accessories",
    price: 2250,
    tone: "paper",
    sizes: ONE_SIZE,
    colorways: [CHALK, SAND, GREY],
    soldOut: true,
    noteAr: "كشمير ١٠٠٪، نسيج تويل خفيف",
    noteEn: "100% cashmere, light twill weave",
  },
];

/** Home-page department strip. */
export const mockCategories: readonly {
  key: Category;
  nameAr: string;
  nameEn: string;
  count: number;
  tone: "ink" | "sand" | "paper" | "line";
}[] = [
  { key: "tailoring", nameAr: "البدل", nameEn: "Tailoring", count: 24, tone: "ink" },
  { key: "shirts", nameAr: "القمصان", nameEn: "Shirts", count: 38, tone: "paper" },
  { key: "outerwear", nameAr: "الجاكيتات", nameEn: "Outerwear", count: 19, tone: "sand" },
  { key: "trousers", nameAr: "البناطيل", nameEn: "Trousers", count: 27, tone: "line" },
  { key: "accessories", nameAr: "الإكسسوارات", nameEn: "Accessories", count: 41, tone: "sand" },
];

/** Branch list shown in the footer, for the "find a branch" promise. */
export const mockBranches: readonly {
  nameAr: string;
  nameEn: string;
  cityAr: string;
  cityEn: string;
}[] = [
  { nameAr: "فرع التحرير", nameEn: "Tahrir", cityAr: "القاهرة", cityEn: "Cairo" },
  { nameAr: "فرع سيتي ستارز", nameEn: "City Stars", cityAr: "القاهرة", cityEn: "Cairo" },
  { nameAr: "فرع الميراث", nameEn: "El Miraath", cityAr: "الجيزة", cityEn: "Giza" },
  { nameAr: "فرع سان ستيفانو", nameEn: "San Stefano", cityAr: "الإسكندرية", cityEn: "Alexandria" },
  { nameAr: "فرع المنصورة", nameEn: "El Mansoura", cityAr: "المنصورة", cityEn: "Mansoura" },
];

/** Type-narrows a mock product to the shared domain `Product` shape. */
export function toDomainProduct(product: MockProduct): Product {
  return {
    id: product.id as Product["id"],
    slug: product.slug,
    nameAr: product.nameAr,
    nameEn: product.nameEn,
    category: product.category,
    descriptionAr: product.noteAr,
    descriptionEn: product.noteEn,
    image: { kind: "block", tone: product.tone },
    variants: [],
    colorways: product.colorways.map((c) => ({
      key: c.key,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      hex: c.hex,
    })),
    ...(product.isNew !== undefined ? { isNew: product.isNew } : {}),
    ...(product.soldOut !== undefined ? { isSoldOut: product.soldOut } : {}),
  };
}
