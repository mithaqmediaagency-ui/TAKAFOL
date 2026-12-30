import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// ضع بيانات مشروع Supabase هنا بعد إنشائه.
// استخدم Project URL و anon/publishable key فقط في الواجهة، ولا تضع service_role key هنا.
const SUPABASE_URL = "https://otrrvhhkpdkeukgpehxp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fa_gdisJSRn-SsUU4uuxqQ_ateWXSqw";
const configured = !SUPABASE_URL.startsWith("YOUR_") && !SUPABASE_ANON_KEY.startsWith("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = (id) => document.getElementById(id);
let allBeneficiaries = [];

function message(text) { $("loginMessage").textContent = text; }
function normalize(s="") {
  return String(s).trim().toLowerCase().replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/\s+/g," ");
}
function esc(s="") {
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

$("loginBtn").addEventListener("click", async () => {
  if (!configured) return message("أضف بيانات Supabase في app.js أولًا، ثم جرّب تسجيل الدخول.");
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || !password) return message("اكتب البريد الإلكتروني وكلمة المرور.");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return message(error.message);
  message("");
  await showApp();
});

$("logoutBtn").addEventListener("click", async () => {
  await supabase.auth.signOut();
  $("appPanel").classList.add("hidden");
  $("loginPanel").classList.remove("hidden");
  $("logoutBtn").classList.add("hidden");
});
$("refreshBtn").addEventListener("click", loadBeneficiaries);
$("searchInput").addEventListener("input", renderBeneficiaries);
["statusFilter","typeFilter","areaFilter"].forEach(id => $(id).addEventListener("change", renderBeneficiaries));
$("reportBtn").addEventListener("click", renderDailyReport);

async function showApp() {
  $("loginPanel").classList.add("hidden");
  $("appPanel").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  await loadBeneficiaries();
}
async function loadBeneficiaries() {
  const { data, error } = await supabase.from("beneficiaries")
    .select("id,full_name,national_id,phone,address,card_type,area,status,delivered_at,delivery_source")
    .order("full_name");
  if (error) {
    $("beneficiariesBody").innerHTML = `<tr><td colspan="8">تعذر تحميل البيانات: ${esc(error.message)}</td></tr>`;
    return;
  }
  allBeneficiaries = data || [];
  renderBeneficiaries();
  renderStats();
  renderMissing();
}
function filtered() {
  const q = normalize($("searchInput").value);
  const status = $("statusFilter").value, type = $("typeFilter").value, area = $("areaFilter").value;
  return allBeneficiaries.filter(b => {
    const hay = normalize(`${b.full_name} ${b.national_id} ${b.phone || ""}`);
    return (!q || hay.includes(q)) &&
      (status==="all" || (status==="delivered" ? b.status==="delivered" : b.status!=="delivered")) &&
      (type==="all" || b.card_type===type) && (area==="all" || b.area===area);
  });
}
function renderBeneficiaries() {
  const rows = filtered();
  $("beneficiariesBody").innerHTML = rows.length ? rows.map(b => `
    <tr>
      <td>${esc(b.full_name)}</td><td>${esc(b.national_id)}</td><td>${esc(b.card_type)}</td>
      <td>${esc(b.area)}</td><td>${esc(b.phone || "—")}</td><td>${esc(b.address || "—")}</td>
      <td class="${b.status==="delivered"?"delivered":"not-delivered"}">${b.status==="delivered"?"تم التسليم":"لم يستلم"}</td>
      <td>${b.status==="delivered"
        ? `<button class="secondary" data-action="undo" data-id="${esc(b.id)}">إلغاء التسليم</button>`
        : `<button data-action="deliver" data-id="${esc(b.id)}">تأكيد التسليم</button>`}</td>
    </tr>`).join("") : `<tr><td colspan="8">لا توجد نتائج.</td></tr>`;
  $("beneficiariesBody").querySelectorAll("button[data-action]").forEach(btn =>
    btn.addEventListener("click", () => updateDelivery(btn.dataset.id, btn.dataset.action)));
}
async function updateDelivery(id, action) {
  const delivered = action === "deliver";
  const patch = delivered
    ? {status:"delivered", delivered_at:new Date().toISOString(), delivery_source:"system"}
    : {status:"not_delivered", delivered_at:null, delivery_source:null};
  if (!confirm(delivered ? "تأكيد تسليم البطاقة؟" : "تأكيد إلغاء التسليم؟")) return;
  const { error } = await supabase.from("beneficiaries").update(patch).eq("id", id);
  if (error) return alert("لم يتم حفظ العملية: " + error.message);
  await loadBeneficiaries();
}
function renderStats() {
  const delivered = allBeneficiaries.filter(b=>b.status==="delivered");
  $("totalCount").textContent = allBeneficiaries.length;
  $("deliveredCount").textContent = delivered.length;
  $("remainingCount").textContent = allBeneficiaries.length-delivered.length;
  $("missingCount").textContent = delivered.filter(b=>!b.phone || !b.address).length;
}
function renderMissing() {
  const items = allBeneficiaries.filter(b=>b.status==="delivered" && (!b.phone || !b.address));
  $("missingList").innerHTML = items.length ? items.map(b =>
    `<li class="missing-item">${esc(b.full_name)} — ${!b.phone && !b.address?"الهاتف والعنوان ناقصان":!b.phone?"رقم الهاتف ناقص":"العنوان ناقص"}</li>`
  ).join("") : "<li>لا توجد بيانات ناقصة للمستفيدين الذين تم تسليمهم.</li>";
}
function renderDailyReport() {
  const today = todayLocal();
  const rows = allBeneficiaries.filter(b => b.status==="delivered" && b.delivery_source==="system" && b.delivered_at && b.delivered_at.slice(0,10)===today);
  const areas = ["مصر القديمة","عين الصيرة","أبو السعود"];
  const lines = areas.map(area => `${area}: ${rows.filter(b=>b.area===area).length}`);
  const takaful = rows.filter(b=>b.card_type==="تكافل").length;
  const karama = rows.filter(b=>b.card_type==="كرامة").length;
  $("reportOutput").textContent = `تقرير ${today} — إجمالي تسليمات اليوم: ${rows.length} — تكافل: ${takaful} — كرامة: ${karama} — ${lines.join(" — ")}`;
}
if (configured) {
  supabase.auth.getSession().then(({data}) => { if (data.session) showApp(); });
}