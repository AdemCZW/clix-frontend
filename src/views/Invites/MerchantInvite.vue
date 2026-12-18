<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useToast } from "@/composables/useToast";
import { useConfirm } from "@/composables/useConfirm";
import { useUserStore } from "@/stores/user";
import { apiRequest } from "@/utils/api";
import PageLoader from "@/components/shared/PageLoader.vue";

type Recipient = { email: string; name: string; company: string };
type Skip = { email: string; reason: string };
type HistoryRow = {
  id: number; email: string; name: string; company: string;
  subject: string; status: "sent" | "failed"; error: string; created_at: string;
};
type Info = {
  daily_limit: number; sent_today: number; remaining_today: number; repeat_days: number;
  reply_to: string; cta_url: string; sender_address: string; opted_out_count: number;
  history: HistoryRow[];
};

const userStore = useUserStore();
const { success, error, warning } = useToast();
const { confirm } = useConfirm();

const loading = ref(true);
const busy = ref("");
const info = ref<Info | null>(null);
const previewHtml = ref("");
const previewSubject = ref("");
const checkResult = ref<{ will_send: number; skipped: Skip[]; remaining_today: number; over_limit: boolean } | null>(null);
const lastResult = ref<{ sent: number; failed: Skip[]; skipped: Skip[] } | null>(null);

type Preset = {
  label: string; senderName: string; subject: string; content: string;
  ctaUrl: string; ctaLabel: string; footerText: string;
};

/** 範本：選了就把寄件人、主旨、內容、按鈕、底部說明一起換掉（之後都還能再改） */
const PRESETS: Record<"clix" | "tagalong", Preset> = {
  clix: {
    label: "clix 活動系統",
    senderName: "clix",
    subject: "邀請{company}認識 clix：報名、報到、識別證一次搞定",
    content:
      "{name} 您好：\n\n冒昧來信，我們是 clix，專門協助主辦單位處理活動的報名與現場報到。\n\n" +
      "辦活動時，最花人力的往往是這幾件事：整理報名名單、寄送通知、現場對名單報到、手寫或預先印好名牌。clix 把這些流程串在一起：\n\n" +
      "・報名頁快速建置：票種、自訂欄位、FAQ 拖拉即成，發布就有專屬報名連結\n" +
      "・電子票券自動寄送：報名成功即寄出含 QR Code 的票券\n" +
      "・現場 QR 秒級報到：工作人員用手機一掃即完成，重複報到自動判斷\n" +
      "・識別證即時列印：報到同時送印到現場列印站台\n" +
      "・即時數據：報名數、報到率一目瞭然，名單可一鍵匯出\n\n" +
      "如果{company}近期有活動規劃，很樂意先了解您的需求，再給您具體的建議，不推銷用不到的功能。\n\nclix 團隊 敬上",
    ctaUrl: "https://clix.com.tw/?src=invite#contact",
    ctaLabel: "我有興趣，留下聯絡方式",
    footerText: "您收到這封信，是因為我們想邀請貴單位使用 clix 活動報名與報到服務。",
  },
  tagalong: {
    label: "Tagalong 合作店家",
    senderName: "Tagalong",
    subject: "邀請{company}加入 Tagalong 合作店家",
    content:
      "{name} 您好：\n\n冒昧來信，我們正在推出 Tagalong，一個在台北揪團、交朋友的 App。\n\n" +
      "使用者可以發起或加入小型活動，例如下班慢跑、桌遊、咖啡聊天、看展、爬山，也有一對一的約會模式。每場活動都需要一個好地點，而像{company}這樣的店家，正是大家想去的地方。\n\n" +
      "我們想邀請{company}成為合作店家，一起把人帶進店裡：\n" +
      "・發起活動時，可以直接選{company}當作地點\n" +
      "・可提供 Tagalong 使用者專屬優惠，吸引揪團來店\n" +
      "・平日離峰時段，也能透過小團活動帶來穩定客人\n\n" +
      "目前正在募集第一批合作店家，合作方式可以依店家的狀況調整。如果{company}有興趣，很樂意先聽聽您的想法。\n\nTagalong 團隊 敬上",
    ctaUrl: "https://tagalong-tw.pages.dev/",
    ctaLabel: "看看 Tagalong",
    footerText: "您收到這封信，是因為我們想邀請貴店成為 Tagalong 合作店家。",
  },
};

const presetKey = ref<"clix" | "tagalong">("clix");
const form = reactive({ ...PRESETS.clix, recipientsText: "" });

const applyPreset = async () => {
  const next = PRESETS[presetKey.value];
  const changed = (["senderName", "subject", "content", "ctaUrl", "ctaLabel", "footerText"] as const)
    .some((k) => form[k] !== PRESETS[presetKey.value === "clix" ? "tagalong" : "clix"][k] && form[k] !== next[k]);
  if (changed && !(await confirm({
    title: "換成這個範本？",
    message: "寄件人、主旨、內容、按鈕和底部說明會換成範本內容，你改過的文字會被蓋掉。收件名單不受影響。",
    confirmText: "換範本",
    danger: false,
  }))) {
    presetKey.value = presetKey.value === "clix" ? "tagalong" : "clix";
    return;
  }
  Object.assign(form, { ...next, recipientsText: form.recipientsText });
  previewHtml.value = "";
  previewSubject.value = "";
};

/** 一行一位：信箱, 聯絡人, 商家名稱（逗號或 Tab 分隔，可直接從 Excel 貼上） */
const recipients = computed<Recipient[]>(() =>
  form.recipientsText
    .split(/\r?\n/)
    .map((line) => line.split(/\t|,|，/).map((s) => s.trim()))
    .filter((cols) => cols[0])
    .map(([email, name = "", company = ""]) => ({ email, name, company })),
);

const message = () => ({
  subject: form.subject.trim(),
  content: form.content.trim(),
  sender_name: form.senderName.trim(),
  cta_url: form.ctaUrl.trim(),
  cta_label: form.ctaLabel.trim(),
  footer_text: form.footerText.trim(),
});

const readError = async (res: Response, fallback: string) => {
  const d = await res.json().catch(() => null);
  return d?.detail || fallback;
};

const load = async () => {
  const res = await apiRequest("/api/merchant-invites/");
  if (!res.ok) throw new Error(await readError(res, "載入失敗"));
  info.value = await res.json();
};

const preview = async () => {
  busy.value = "preview";
  try {
    const first = recipients.value[0];
    const res = await apiRequest("/api/merchant-invites/preview/", {
      method: "POST",
      body: JSON.stringify({ ...message(), name: first?.name, company: first?.company }),
    });
    if (!res.ok) throw new Error(await readError(res, "預覽失敗"));
    const d = await res.json();
    previewHtml.value = d.html;
    previewSubject.value = d.subject;
  } catch (e) {
    error((e as Error).message);
  } finally {
    busy.value = "";
  }
};

const sendTest = async () => {
  busy.value = "test";
  try {
    const first = recipients.value[0];
    const res = await apiRequest("/api/merchant-invites/test/", {
      method: "POST",
      body: JSON.stringify({ ...message(), name: first?.name, company: first?.company }),
    });
    if (!res.ok) throw new Error(await readError(res, "測試信寄送失敗"));
    const d = await res.json();
    success(`測試信已寄到 ${d.sent_to}`);
  } catch (e) {
    error((e as Error).message);
  } finally {
    busy.value = "";
  }
};

const check = async () => {
  if (!recipients.value.length) return warning("請先貼上收件名單");
  busy.value = "check";
  try {
    const res = await apiRequest("/api/merchant-invites/", {
      method: "POST",
      body: JSON.stringify({ ...message(), recipients: recipients.value, dry_run: true }),
    });
    if (!res.ok) throw new Error(await readError(res, "檢查失敗"));
    checkResult.value = await res.json();
  } catch (e) {
    error((e as Error).message);
  } finally {
    busy.value = "";
  }
};

const send = async () => {
  await check();
  const c = checkResult.value;
  if (!c) return;
  if (!c.will_send) return warning("名單裡沒有可以寄送的信箱");
  if (c.over_limit) return warning(`今天還能寄 ${c.remaining_today} 封，這次有 ${c.will_send} 封，請分批或明天再寄`);
  const ok = await confirm({
    title: "確定寄出邀請信？",
    message:
      `將寄出 ${c.will_send} 封` + (c.skipped.length ? `，略過 ${c.skipped.length} 筆` : "") +
      `\n寄件人：${form.senderName || "clix"}\n主旨：${form.subject}\n\n寄出後無法收回。`,
    confirmText: "確認寄出",
    danger: false,
  });
  if (!ok) return;
  busy.value = "send";
  try {
    const res = await apiRequest("/api/merchant-invites/", {
      method: "POST",
      body: JSON.stringify({ ...message(), recipients: recipients.value }),
    });
    if (!res.ok) throw new Error(await readError(res, "寄送失敗"));
    const d = await res.json();
    lastResult.value = d;
    checkResult.value = null;
    if (d.failed.length) warning(`已寄出 ${d.sent} 封，${d.failed.length} 封失敗`);
    else success(`已寄出 ${d.sent} 封邀請信`);
    form.recipientsText = "";
    await load();
  } catch (e) {
    error((e as Error).message);
  } finally {
    busy.value = "";
  }
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false,
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

onMounted(async () => {
  try {
    if (userStore.isSuperAdmin) await load();
  } catch (e) {
    error((e as Error).message);
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div v-if="userStore.isSuperAdmin" class="invite-view">
    <PageLoader v-if="loading" text="載入中..." />
    <template v-else>
      <header class="head">
        <div>
          <h1>商家邀請</h1>
          <p class="sub">寄邀請信給想合作的商家。寄件人顯示你填的名稱，商家按「回覆」會寄到業務信箱。</p>
        </div>
        <div v-if="info" class="quota" :class="{ empty: info.remaining_today === 0 }">
          今天還能寄 <b>{{ info.remaining_today }}</b> / {{ info.daily_limit }} 封
        </div>
      </header>

      <div v-if="info" class="facts">
        <span>寄件地址 <code>{{ info.sender_address }}</code></span>
        <span>回覆會寄到 <code>{{ info.reply_to || "（未設定）" }}</code></span>
        <span>{{ info.repeat_days }} 天內寄過的信箱會自動略過</span>
        <span>已退訂 {{ info.opted_out_count }} 個信箱</span>
      </div>

      <div class="grid">
        <section class="card">
          <h2>信件內容</h2>
          <label>範本
            <select v-model="presetKey" @change="applyPreset">
              <option v-for="(p, k) in PRESETS" :key="k" :value="k">{{ p.label }}</option>
            </select>
          </label>
          <label>寄件人名稱<input v-model="form.senderName" maxlength="40" placeholder="clix" /></label>
          <label>主旨<input v-model="form.subject" maxlength="150" /></label>
          <label>
            內容
            <textarea v-model="form.content" rows="11" maxlength="5000"></textarea>
          </label>
          <p class="hint">
            可用 <code>{name}</code>（聯絡人，沒填會用商家名稱）、<code>{company}</code>（商家名稱）。
          </p>
          <div class="row2">
            <label>按鈕文字<input v-model="form.ctaLabel" maxlength="30" placeholder="我有興趣，留下聯絡方式" /></label>
            <label>按鈕連結<input v-model="form.ctaUrl" maxlength="300" placeholder="https://…（留空就不放按鈕）" /></label>
          </div>
          <label>信件底部說明<input v-model="form.footerText" maxlength="200" placeholder="您收到這封信，是因為…" /></label>
          <p class="hint">信末一定會附上「點這裡退訂」連結；商家按「回覆」會寄到 {{ info?.reply_to || "業務信箱" }}。</p>

          <h2 class="mt">收件名單</h2>
          <textarea
            v-model="form.recipientsText"
            rows="7"
            class="mono"
            placeholder="一行一位：信箱, 聯絡人, 商家名稱&#10;shop@example.com, 王經理, 好店咖啡&#10;（可直接從 Excel 複製三欄貼上）"
          ></textarea>
          <p class="hint">共 {{ recipients.length }} 筆</p>

          <div class="actions">
            <button class="btn" :disabled="!!busy" @click="preview">{{ busy === "preview" ? "產生中…" : "預覽" }}</button>
            <button class="btn" :disabled="!!busy" @click="sendTest">{{ busy === "test" ? "寄送中…" : "寄測試信給我" }}</button>
            <button class="btn" :disabled="!!busy || !recipients.length" @click="check">{{ busy === "check" ? "檢查中…" : "檢查名單" }}</button>
            <button class="btn primary" :disabled="!!busy || !recipients.length || info?.remaining_today === 0" @click="send">
              {{ busy === "send" ? "寄送中…" : `寄出邀請` }}
            </button>
          </div>

          <div v-if="checkResult" class="result">
            <p>可寄 <b>{{ checkResult.will_send }}</b> 封，略過 {{ checkResult.skipped.length }} 筆
              <span v-if="checkResult.over_limit" class="warn">（超過今天剩餘的 {{ checkResult.remaining_today }} 封）</span></p>
            <ul v-if="checkResult.skipped.length">
              <li v-for="s in checkResult.skipped" :key="s.email + s.reason">{{ s.email || "（空白）" }}：{{ s.reason }}</li>
            </ul>
          </div>
          <div v-if="lastResult" class="result">
            <p>上次寄出 <b>{{ lastResult.sent }}</b> 封</p>
            <ul v-if="lastResult.failed.length">
              <li v-for="f in lastResult.failed" :key="f.email" class="warn">{{ f.email }}：{{ f.reason }}</li>
            </ul>
          </div>
        </section>

        <section class="card">
          <h2>預覽</h2>
          <p v-if="previewSubject" class="subject">主旨：{{ previewSubject }}</p>
          <iframe v-if="previewHtml" class="preview" sandbox="" :srcdoc="previewHtml" title="邀請信預覽"></iframe>
          <p v-else class="hint">按「預覽」看信件長什麼樣子（會用名單第一筆的名稱代入）。</p>
        </section>
      </div>

      <section v-if="info" class="card">
        <h2>寄送紀錄 <small>（最近 200 筆）</small></h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>時間</th><th>商家</th><th>聯絡人</th><th>信箱</th><th>狀態</th></tr></thead>
            <tbody>
              <tr v-for="r in info.history" :key="r.id">
                <td>{{ fmt(r.created_at) }}</td>
                <td>{{ r.company || "—" }}</td>
                <td>{{ r.name || "—" }}</td>
                <td>{{ r.email }}</td>
                <td>
                  <span :class="['pill', r.status]" :title="r.error">{{ r.status === "sent" ? "已寄出" : "失敗" }}</span>
                </td>
              </tr>
              <tr v-if="!info.history.length"><td colspan="5" class="empty-row">還沒有寄過邀請信</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
  <div v-else class="invite-view"><p class="hint">只有超級管理員可以使用商家邀請。</p></div>
</template>

<style scoped>
.invite-view { padding: 24px; display: flex; flex-direction: column; gap: 18px; color: var(--text-main); }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
h1 { margin: 0; font-size: 22px; }
.sub { margin: 6px 0 0; color: var(--text-secondary); font-size: 14px; }
.quota { padding: 8px 14px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-color); font-size: 14px; }
.quota b { color: var(--accent); font-size: 18px; }
.quota.empty b { color: var(--danger); }
.facts { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 13px; color: var(--text-secondary); }
code { font-size: 12px; background: var(--bg-hover); padding: 1px 6px; border-radius: 5px; }
.grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; }
@media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
.card { background: var(--bg-card); border: 1px solid var(--border-light); border-radius: 14px; padding: 18px 20px; min-width: 0; }
h2 { margin: 0 0 12px; font-size: 16px; }
h2 small { font-weight: 400; color: var(--text-muted); font-size: 12px; }
.mt { margin-top: 20px; }
label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--text-secondary); margin-bottom: 12px; }
.row2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 12px; }
@media (max-width: 600px) { .row2 { grid-template-columns: 1fr; } }
input, textarea, select {
  font: inherit; font-size: 14px; color: var(--text-main); background: var(--bg-primary);
  border: 1px solid var(--border-color); border-radius: 9px; padding: 9px 11px; width: 100%; box-sizing: border-box;
}
textarea { resize: vertical; line-height: 1.6; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
input:focus, textarea:focus, select:focus { outline: none; border-color: var(--accent); }
.hint { font-size: 12px; color: var(--text-muted); margin: 6px 0 0; line-height: 1.6; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
.btn { padding: 9px 16px; border-radius: 9px; border: 1px solid var(--border-color); background: var(--bg-primary); color: var(--text-main); cursor: pointer; font-size: 14px; }
.btn:hover:not(:disabled) { background: var(--bg-hover); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn.primary:hover:not(:disabled) { background: var(--accent-hover); }
.btn:disabled { opacity: .5; cursor: not-allowed; }
.result { margin-top: 14px; padding: 12px 14px; border-radius: 10px; background: var(--bg-hover); font-size: 13px; }
.result p { margin: 0; }
.result ul { margin: 8px 0 0; padding-left: 18px; max-height: 160px; overflow: auto; }
.warn { color: var(--danger); }
.subject { font-size: 13px; color: var(--text-secondary); margin: 0 0 10px; }
.preview { width: 100%; height: 560px; border: 1px solid var(--border-light); border-radius: 10px; background: #f4f6f9; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border-light); white-space: nowrap; }
th { color: var(--text-muted); font-weight: 500; }
.pill { padding: 2px 9px; border-radius: 999px; font-size: 12px; }
.pill.sent { background: rgba(22, 122, 103, .12); color: var(--accent); }
.pill.failed { background: rgba(220, 53, 69, .12); color: var(--danger); cursor: help; }
.empty-row { text-align: center; color: var(--text-muted); padding: 22px; }
</style>
