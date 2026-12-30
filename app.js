import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// ضع بيانات مشروع Supabase هنا بعد إنشائه.
// استخدم Project URL و anon/publishable key فقط في الواجهة، ولا تضع service_role key هنا.
const SUPABASE_URL = "https://otrrvhhkpdkeukgpehxp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fa_gdisJSRn-SsUU4uuxqQ_ateWXSqw";
const configured = !SUPABASE_URL.startsWith("YOUR_") && !SUPABASE_ANON_KEY.startsWith("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = (id) => document.getElementById(id);
let allBeneficiaries = [];
let searchSubmitted = false;
let submittedQuery = "";

function message(text) { $("loginMessage").textContent = text; }
function normalize(s="") {
  return String(s).trim().toLowerCase()
    .replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\s+/g," ");
}
function normalizeDigits(s="") {
  return String(s).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g, "");
}
function editDistance(a, b, limit=1) {
  if (Math.abs(a.length-b.length) > limit) return limit+1;
  let prev = Array.from({length:b.length+1}, (_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    const cur=[i]; let rowMin=i;
    for (let j=1;j<=b.length;j++) {
      cur[j]=Math.min(cur[j-1]+1, prev[j]+1, prev[j-1]+(a[i-1]===b[j-1]?0:1));
      rowMin=Math.min(rowMin,cur[j]);
    }
    if (rowMin>limit) return limit+1;
    prev=cur;
  }
  return prev[b.length];
}
function matchesQuery(b, rawQuery) {
  const qName=normalize(rawQuery).replace(/[^\p{L}\p{N}]/gu, "");
  const qDigits=normalizeDigits(rawQuery);
  if (!qName && !qDigits) return false;
  const name=normalize(b.full_name).replace(/[^\p{L}\p{N}]/gu, "");
  const nameParts=normalize(b.full_name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const nationalId=normalizeDigits(b.national_id);
  const phone=normalizeDigits(b.phone || "");
  const nameMatch = qName && (name.includes(qName) || (qName.length>=3 && (nameParts.some(part => editDistance(part,qName,1)<=1) || editDistance(name,qName,1)<=1)));
  const idMatch = qDigits && (nationalId.includes(qDigits) || (qDigits.length>=13 && editDistance(nationalId,qDigits,1)<=1));
  const phoneMatch = qDigits && phone.includes(qDigits);
  return Boolean(nameMatch || idMatch || phoneMatch);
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
$("searchBtn").addEventListener("click", () => {
  submittedQuery = $("searchInput").value.trim();
  searchSubmitted = submittedQuery.length > 0;
  renderBeneficiaries();
});
$("searchInput").addEventListener("keydown", e => {
  if (e.key === "Enter") $("searchBtn").click();
});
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
  searchSubmitted = false; submittedQuery = "";
  $("searchInput").value = "";
  renderBeneficiaries();
  renderStats();
  renderMissing();
}
function filtered() {
  if (!searchSubmitted) return [];
  const q = submittedQuery;
  const status = $("statusFilter").value, type = $("typeFilter").value, area = $("areaFilter").value;
  return allBeneficiaries.filter(b => {
    return matchesQuery(b, q) &&
      (status==="all" || (status==="delivered" ? b.status==="delivered" : b.status!=="delivered")) &&
      (type==="all" || b.card_type===type) && (area==="all" || b.area===area);
  });
}
function renderBeneficiaries() {
  if (!searchSubmitted) { $("beneficiariesBody").innerHTML = `<tr><td colspan="8">اكتب الاسم أو الرقم القومي أو الهاتف ثم اضغط بحث لعرض النتائج.</td></tr>`; return; }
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
  const beneficiary = allBeneficiaries.find(item => item.id === id);
  if (!beneficiary) return alert("لم يتم العثور على بيانات المستفيد. حدّث الصفحة وحاول مرة أخرى.");

  let patch;
  if (delivered) {
    // قبل التسليم، اطلب استكمال الهاتف والعنوان إذا كان أي منهما ناقصًا.
    let phone = (beneficiary.phone || "").trim();
    let address = (beneficiary.address || "").trim();

    if (!phone || !address) {
      const missing = [!phone ? "رقم الهاتف" : null, !address ? "العنوان" : null].filter(Boolean).join(" و");
      alert(`تنبيه: بيانات المستفيد ناقصة (${missing}). أكمل البيانات الناقصة قبل تأكيد الاستلام.`);
      if (!phone) {
        const value = prompt("اكتب رقم هاتف المستفيد:", "");
        if (value === null) return;
        phone = value.trim();
        if (!phone) return alert("لا يمكن إتمام التسليم قبل إدخال رقم الهاتف.");
      }
      if (!address) {
        const value = prompt("اكتب عنوان المستفيد:", "");
        if (value === null) return;
        address = value.trim();
        if (!address) return alert("لا يمكن إتمام التسليم قبل إدخال العنوان.");
      }
    }

    if (!confirm("هل راجعت الاسم والرقم القومي والبيانات؟ تأكيد تسليم البطاقة؟")) return;
    patch = {
      phone,
      address,
      status: "delivered",
      delivered_at: new Date().toISOString(),
      delivery_source: "system"
    };
  } else {
    if (!confirm("تأكيد إلغاء التسليم؟")) return;
    patch = {status:"not_delivered", delivered_at:null, delivery_source:null};
  }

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