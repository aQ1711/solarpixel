import type { Lang } from "@/lib/siteProjects/labourText";
import type { SiteChangeStatus } from "@/lib/siteProjects/types";

/** Words for the labour head's "customer changes" card, English and Urdu.
 *  Item names and notes typed by people are shown as written. */
export interface ChangeDict {
  title: string;
  open: (n: number) => string;
  request: string;
  whatChanged: string;
  whatChangedHint: string;
  items: string;
  add: string;
  remove: string;
  addRow: string;
  itemName: string;
  unit: string;
  quantity: string;
  price: string;
  extraFee: string;
  total: string;
  send: string;
  cancel: string;
  noChanges: string;
  waitingForItems: string;
  sentBack: string;
  rejected: string;
  payoutAdded: string;
  enterItems: string;
  fixItems: string;
  raisedBy: (who: string) => string;
  change: (n: number) => string;
  status: Record<SiteChangeStatus, string>;
  errSave: string;
  errNetwork: string;
}

export const CHANGE_TEXT: Record<Lang, ChangeDict> = {
  en: {
    title: "Customer changes",
    open: (n) => `${n} open. End the site after they are decided.`,
    request: "Customer wants a change",
    whatChanged: "What does the customer want?",
    whatChangedHint: "For example: a bigger battery, one more panel row",
    items: "Extra items",
    add: "Add",
    remove: "Remove",
    addRow: "Add another item",
    itemName: "Item",
    unit: "Unit",
    quantity: "Qty",
    price: "Price each",
    extraFee: "Your extra fee for this change",
    total: "Total",
    send: "Send for approval",
    cancel: "Cancel",
    noChanges: "No changes yet.",
    waitingForItems: "The office has noted a customer request. Enter the items and prices.",
    sentBack: "Sent back",
    rejected: "Rejected",
    payoutAdded: "Added to your payout",
    enterItems: "Enter items and prices",
    fixItems: "Fix the items and prices",
    raisedBy: (who) => `Raised by ${who}`,
    change: (n) => `Change ${n}`,
    status: { REQUESTED: "Enter items", SUBMITTED: "Awaiting approval", REVISION_REQUESTED: "Changes requested", APPROVED: "Approved", REJECTED: "Rejected" },
    errSave: "Could not save the change.",
    errNetwork: "Network error. Please try again.",
  },
  ur: {
    title: "کسٹمر کی تبدیلیاں",
    open: (n) => `${n} کھلی ہیں۔ فیصلے کے بعد سائٹ ختم کریں۔`,
    request: "کسٹمر تبدیلی چاہتا ہے",
    whatChanged: "کسٹمر کیا چاہتا ہے؟",
    whatChangedHint: "مثلاً: بڑی بیٹری، ایک اور پینل قطار",
    items: "اضافی سامان",
    add: "شامل",
    remove: "نکالیں",
    addRow: "ایک اور آئٹم شامل کریں",
    itemName: "آئٹم",
    unit: "یونٹ",
    quantity: "تعداد",
    price: "فی قیمت",
    extraFee: "اس تبدیلی کی آپ کی اضافی فیس",
    total: "کل",
    send: "منظوری کے لیے بھیجیں",
    cancel: "منسوخ",
    noChanges: "ابھی کوئی تبدیلی نہیں۔",
    waitingForItems: "دفتر نے کسٹمر کی درخواست نوٹ کی ہے۔ سامان اور قیمتیں لکھیں۔",
    sentBack: "واپس بھیجی گئی",
    rejected: "مسترد",
    payoutAdded: "آپ کی ادائیگی میں شامل",
    enterItems: "سامان اور قیمتیں لکھیں",
    fixItems: "سامان اور قیمتیں درست کریں",
    raisedBy: (who) => `${who} نے بنائی`,
    change: (n) => `تبدیلی ${n}`,
    status: { REQUESTED: "سامان لکھیں", SUBMITTED: "منظوری کا انتظار", REVISION_REQUESTED: "تبدیلی کا کہا گیا", APPROVED: "منظور", REJECTED: "مسترد" },
    errSave: "تبدیلی محفوظ نہیں ہو سکی۔",
    errNetwork: "نیٹ ورک کا مسئلہ۔ دوبارہ کوشش کریں۔",
  },
};
