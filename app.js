import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// إعدادات Supabase
const SUPABASE_URL = "https://otrrvhhkpdkeukgpehxp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fa_gdisJSRn-SsUU4uuxqQ_ateWXSqw";

const configured =
  !SUPABASE_URL.startsWith("YOUR_") &&
  !SUPABASE_ANON_KEY.startsWith("YOUR_");

const supabase = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const $ = (id) => document.getElementById(id);

let allBeneficiaries = [];
let searchSubmitted = false;
let submittedQuery = "";
let lastReport = null;

function message(text) {
  $("loginMessage").textContent = text;
}

/* =====================================
   النوافذ والتنبيهات
===================================== */

function appDialog({
  title = "تنبيه",
  message = "",
  fields = [],
  confirmText = "حسنًا",
  cancelText = "إلغاء",
  showCancel = false,
  tone = "info"
} = {}) {
  return new Promise((resolve) => {
    const modal = $("appModal");
    const fieldsBox = $("modalFields");
    const confirm = $("modalConfirm");
    const cancel = $("modalCancel");

    $("modalTitle").textContent = title;
    $("modalMessage").textContent = message;

    const mark = $("modalMark");
    mark.className = `modal-mark ${tone}`;
    mark.textContent =
      tone === "success" ? "✓" :
      tone === "error" ? "×" :
      tone === "warning" ? "!" : "i";

    fieldsBox.innerHTML = "";

    for (const field of fields) {
      const wrap = document.createElement("label");
      wrap.textContent = field.label;

      // الإصلاح: إنشاء textarea أو input حسب نوع الحقل
      const input = document.createElement(
        field.multiline ? "textarea" : "input"
      );

      // لا نعيّن type للـ textarea
      if (!field.multiline) {
        input.type = field.type || "text";
      }

      input.value = field.value || "";
      input.placeholder = field.placeholder || "";
      input.autocomplete = "off";
      input.required = !!field.required;
      input.dataset.field = field.name;

      wrap.appendChild(input);
      fieldsBox.appendChild(wrap);
    }

    confirm.textContent = confirmText;
    cancel.textContent = cancelText;
    cancel.classList.toggle("hidden", !showCancel);

    modal.classList.remove("hidden");

    const finish = (value) => {
      modal.classList.add("hidden");

      confirm.removeEventListener("click", onConfirm);
      cancel.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);

      resolve(value);
    };

    const onConfirm = () => {
      const values = {};

      for (const input of fieldsBox.querySelectorAll("input,textarea")) {
        if (input.required && !input.value.trim()) {
          input.focus();
          return;
        }

        values[input.dataset.field] = input.value.trim();
      }

      finish(values);
    };

    const onCancel = () => finish(null);

    const onBackdrop = (e) => {
      if (e.target === modal && showCancel) {
        finish(null);
      }
    };

    const onKey = (e) => {
      if (e.key === "Escape" && showCancel) {
        finish(null);
      }
    };

    confirm.addEventListener("click", onConfirm);
    cancel.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);

    const first = fieldsBox.querySelector("input,textarea");

    if (first) first.focus();
    else confirm.focus();
  });
}

async function appNotice(title, message, tone = "info") {
  await appDialog({
    title,
    message,
    confirmText: "حسنًا",
    tone
  });
}

async function appConfirm(
  title,
  message,
  confirmText = "تأكيد",
  tone = "warning"
) {
  return !!(
    await appDialog({
      title,
      message,
      confirmText,
      showCancel: true,
      tone
    })
  );
}

/* =====================================
   تطبيع البحث العربي
===================================== */

function normalize(s = "") {
  return String(s)
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[٠-٩]/g, d =>
      String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
    )
    .replace(/\s+/g, " ");
}

function normalizeDigits(s = "") {
  return String(s)
    .replace(/[٠-٩]/g, d =>
      String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
    )
    .replace(/[^0-9]/g, "");
}

function editDistance(a, b, limit = 1) {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1;
  }

  let prev = Array.from(
    { length: b.length + 1 },
    (_, i) => i
  );

  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;

    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        cur[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );

      rowMin = Math.min(rowMin, cur[j]);
    }

    if (rowMin > limit) return limit + 1;

    prev = cur;
  }

  return prev[b.length];
}

function matchesQuery(b, rawQuery) {
  const qName = normalize(rawQuery).replace(/[^\p{L}\p{N}]/gu, "");
  const qDigits = normalizeDigits(rawQuery);

  if (!qName && !qDigits) return false;

  const full = normalize(b.full_name).replace(/[^\p{L}\p{N}]/gu, "");

  const parts = normalize(b.full_name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

  const id = normalizeDigits(b.national_id);
  const phone = normalizeDigits(b.phone || "");

  const nameMatch =
    qName &&
    (
      full.includes(qName) ||
      (
        qName.length >= 3 &&
        (
          parts.some(p => editDistance(p, qName, 1) <= 1) ||
          editDistance(full, qName, 1) <= 1
        )
      )
    );

  const idMatch =
    qDigits &&
    (
      id.includes(qDigits) ||
      (
        qDigits.length >= 13 &&
        editDistance(id, qDigits, 1) <= 1
      )
    );

  return Boolean(
    nameMatch ||
    idMatch ||
    (qDigits && phone.includes(qDigits))
  );
}

/* =====================================
   أدوات مساعدة
===================================== */

function esc(s = "") {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function todayLocal() {
  const d = new Date();

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function downloadFile(
  name,
  content,
  type = "application/json;charset=utf-8"
) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = name;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v) {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

function rowsToCSV(rows, headers) {
  return "\uFEFF" + [
    headers.map(csvCell).join(","),
    ...rows.map(r => headers.map(h => csvCell(r[h])).join(","))
  ].join("\r\n");
}

/* =====================================
   سجل العمليات
===================================== */

async function logOperation(
  beneficiaryId,
  operationType,
  details = {}
) {
  const { error } = await supabase
    .from("operation_log")
    .insert({
      beneficiary_id: beneficiaryId,
      operation_type: operationType,
      details
    });

  if (error) {
    console.warn(
      "تعذر تسجيل العملية في سجل العمليات:",
      error.message
    );
  }

  return !error;
}

/* =====================================
   تسجيل الدخول والخروج
===================================== */

$("loginBtn").addEventListener("click", async () => {
  if (!configured) {
    return message("بيانات Supabase غير مكتملة في app.js.");
  }

  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    return message("اكتب البريد الإلكتروني وكلمة المرور.");
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    return appNotice(
      "تعذر تسجيل الدخول",
      "راجع البريد الإلكتروني وكلمة المرور ثم حاول مرة أخرى.",
      "error"
    );
  }

  message("");
  await showApp();

  await appNotice(
    "مرحبًا بك",
    "تم تسجيل الدخول بنجاح.",
    "success"
  );
});

$("logoutBtn").addEventListener("click", async () => {
  if (
    !await appConfirm(
      "تسجيل الخروج",
      "هل تريد إنهاء الجلسة الحالية؟",
      "تسجيل الخروج",
      "warning"
    )
  ) return;

  await supabase.auth.signOut();

  $("appPanel").classList.add("hidden");
  $("loginPanel").classList.remove("hidden");
  $("logoutBtn").classList.add("hidden");

  await appNotice(
    "تم تسجيل الخروج",
    "تم إنهاء الجلسة بأمان.",
    "success"
  );
});

/* =====================================
   أحداث الواجهة
===================================== */

$("refreshBtn").addEventListener("click", loadBeneficiaries);

$("searchBtn").addEventListener("click", () => {
  submittedQuery = $("searchInput").value.trim();
  searchSubmitted = !!submittedQuery;
  renderBeneficiaries();
});

$("searchInput").addEventListener("keydown", e => {
  if (e.key === "Enter") $("searchBtn").click();
});

["statusFilter", "typeFilter", "areaFilter"].forEach(id => {
  $(id).addEventListener("change", renderBeneficiaries);
});

$("reportBtn").addEventListener("click", renderDailyReport);
$("backupBtn").addEventListener("click", createBackup);
$("exportBtn").addEventListener("click", exportBeneficiaries);
$("printBtn").addEventListener("click", () => window.print());
$("auditRefreshBtn").addEventListener("click", loadAuditLog);

/* =====================================
   تحميل التطبيق
===================================== */

async function showApp() {
  $("loginPanel").classList.add("hidden");
  $("appPanel").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");

  await loadBeneficiaries();
  await loadAuditLog();
}

async function loadBeneficiaries() {
  $("beneficiariesBody").innerHTML =
    '<tr><td colspan="8">جارٍ تحميل البيانات...</td></tr>';

  const { data, error } = await supabase
    .from("beneficiaries")
    .select("id,full_name,national_id,phone,address,card_type,area,status,delivered_at,delivery_source,historical_delivery_date,created_at,updated_at")
    .order("full_name");

  if (error) {
    $("beneficiariesBody").innerHTML =
      `<tr><td colspan="8">تعذر تحميل البيانات: ${esc(error.message)}</td></tr>`;
    return;
  }

  allBeneficiaries = data || [];
  searchSubmitted = false;
  submittedQuery = "";
  $("searchInput").value = "";

  renderBeneficiaries();
  renderStats();
  renderMissing();
  renderDailyReport();
}

/* =====================================
   البحث وعرض المستفيدين
===================================== */

function filtered() {
  if (!searchSubmitted) return [];

  const q = submittedQuery;
  const status = $("statusFilter").value;
  const type = $("typeFilter").value;
  const area = $("areaFilter").value;

  return allBeneficiaries.filter(b =>
    matchesQuery(b, q) &&
    (
      status === "all" ||
      (status === "delivered"
        ? b.status === "delivered"
        : b.status !== "delivered")
    ) &&
    (type === "all" || b.card_type === type) &&
    (area === "all" || b.area === area)
  );
}

function renderBeneficiaries() {
  if (!searchSubmitted) {
    $("beneficiariesBody").innerHTML =
      '<tr><td colspan="8">اكتب الاسم أو الرقم القومي أو الهاتف ثم اضغط بحث لعرض النتائج.</td></tr>';
    return;
  }

  const rows = filtered();

  $("beneficiariesBody").innerHTML = rows.length
    ? rows.map(b => `
      <tr>
        <td>${esc(b.full_name)}</td>
        <td>${esc(b.national_id)}</td>
        <td>${esc(b.card_type)}</td>
        <td>${esc(b.area)}</td>
        <td>${esc(b.phone || "—")}</td>
        <td>${esc(b.address || "—")}</td>
        <td class="${b.status === "delivered" ? "delivered" : "not-delivered"}">
          ${b.status === "delivered" ? "تم التسليم" : "لم يستلم"}
        </td>
        <td class="actions">
          <button class="secondary" data-action="edit" data-id="${esc(b.id)}">
            تعديل البيانات
          </button>
          ${
            b.status === "delivered"
              ? `<button class="danger" data-action="undo" data-id="${esc(b.id)}">إلغاء التسليم</button>`
              : `<button data-action="deliver" data-id="${esc(b.id)}">تأكيد التسليم</button>`
          }
        </td>
      </tr>
    `).join("")
    : '<tr><td colspan="8">لا توجد نتائج مطابقة.</td></tr>';

  $("beneficiariesBody")
    .querySelectorAll("button[data-action]")
    .forEach(btn => {
      btn.addEventListener("click", () => {
        if (btn.dataset.action === "edit") {
          editContact(btn.dataset.id);
        } else {
          updateDelivery(btn.dataset.id, btn.dataset.action);
        }
      });
    });
}

/* =====================================
   تعديل بيانات المستفيد
===================================== */

async function editContact(id) {
  const savedQuery = $("searchInput").value.trim();

  const b = allBeneficiaries.find(x => x.id === id);

  if (!b) {
    return appNotice(
      "المستفيد غير موجود",
      "حدّث البيانات وحاول مرة أخرى.",
      "warning"
    );
  }

  const values = await appDialog({
    title: "تعديل بيانات المستفيد",
    message: `تحديث بيانات ${b.full_name}.`,
    fields: [
      {
        name: "phone",
        label: "رقم الهاتف",
        type: "tel",
        value: b.phone || "",
        placeholder: "أدخل رقم الهاتف"
      },
      {
        name: "address",
        label: "العنوان",
        value: b.address || "",
        placeholder: "أدخل العنوان بالتفصيل",
        multiline: true
      }
    ],
    confirmText: "حفظ البيانات",
    showCancel: true,
    tone: "info"
  });

  if (!values) return;

  const patch = {
    phone: values.phone || null,
    address: values.address || null,
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase
    .from("beneficiaries")
    .update(patch)
    .eq("id", id);

  if (error) {
    return appNotice(
      "تعذر حفظ البيانات",
      error.message,
      "error"
    );
  }

  await logOperation(id, "update_contact", {
    phone_changed: patch.phone !== b.phone,
    address_changed: patch.address !== b.address
  });

  await loadBeneficiaries();
  await loadAuditLog();

  if (savedQuery) {
    $("searchInput").value = savedQuery;
    submittedQuery = savedQuery;
    searchSubmitted = true;
    renderBeneficiaries();
  }

  await appNotice(
    "تم الحفظ بنجاح",
    "تم تحديث بيانات المستفيد.",
    "success"
  );
}

/* =====================================
   تسجيل التسليم وإلغاء التسليم
===================================== */

async function updateDelivery(id, action) {
  const b = allBeneficiaries.find(x => x.id === id);

  if (!b) {
    return appNotice(
      "المستفيد غير موجود",
      "حدّث البيانات وحاول مرة أخرى.",
      "warning"
    );
  }

  if (action === "deliver") {
    const missingPhone = !(b.phone || "").trim();
    const missingAddress = !(b.address || "").trim();

    if (missingPhone || missingAddress) {
      const fields = [];

      if (missingPhone) {
        fields.push({
          name: "phone",
          label: "رقم الهاتف",
          type: "tel",
          placeholder: "أدخل رقم الهاتف",
          required: true
        });
      }

      if (missingAddress) {
        fields.push({
          name: "address",
          label: "العنوان",
          placeholder: "أدخل العنوان بالتفصيل",
          multiline: true,
          required: true
        });
      }

      const values = await appDialog({
        title: "استكمال البيانات المطلوبة",
        message: `البيانات الناقصة: ${
          [
            missingPhone ? "رقم الهاتف" : null,
            missingAddress ? "العنوان" : null
          ].filter(Boolean).join(" و")
        }. احفظ البيانات أولًا؛ لن يتم تسجيل الاستلام في هذه الخطوة.`,
        fields,
        confirmText: "حفظ البيانات",
        showCancel: true,
        tone: "warning"
      });

      if (!values) return;

      const phone = missingPhone
        ? values.phone
        : (b.phone || "");

      const address = missingAddress
        ? values.address
        : (b.address || "");

      if (!String(phone).trim() || !String(address).trim()) {
        return appNotice(
          "بيانات غير مكتملة",
          "اكتب رقم الهاتف والعنوان المطلوبين. لم يتم تسجيل الاستلام.",
          "warning"
        );
      }

      const { error } = await supabase
        .from("beneficiaries")
        .update({
          phone: String(phone).trim(),
          address: String(address).trim(),
          updated_at: new Date().toISOString()
        })
        .eq("id", id);

      if (error) {
        return appNotice(
          "تعذر حفظ البيانات",
          error.message,
          "error"
        );
      }

      await logOperation(
        id,
        "complete_contact_before_delivery",
        {
          phone_added: missingPhone,
          address_added: missingAddress
        }
      );

      await loadBeneficiaries();
      await loadAuditLog();

      await appNotice(
        "تم حفظ البيانات بنجاح",
        "حالة المستفيد ما زالت (لم يستلم). راجع البيانات ثم اضغط تأكيد الاستلام مرة أخرى عند الجاهزية.",
        "success"
      );

      return;
    }

    const duplicate = allBeneficiaries.find(x =>
      x.id !== id &&
      normalizeDigits(x.national_id) === normalizeDigits(b.national_id) &&
      x.card_type === b.card_type
    );

    if (duplicate) {
      return appNotice(
        "تم إيقاف التسليم",
        "يوجد سجل آخر بنفس الرقم القومي ونوع البطاقة. راجع التكرار قبل المتابعة.",
        "warning"
      );
    }

    const ok = await appConfirm(
      "مراجعة نهائية للتسليم",
      `الاسم: ${b.full_name}
الرقم القومي: ${b.national_id}
نوع البطاقة: ${b.card_type}

هل تؤكد تسليم البطاقة؟`,
      "تأكيد الاستلام",
      "warning"
    );

    if (!ok) return;

    const now = new Date().toISOString();

    const { data, error } = await supabase
      .from("beneficiaries")
      .update({
        status: "delivered",
        delivered_at: now,
        delivery_source: "system",
        updated_at: now
      })
      .eq("id", id)
      .eq("status", "not_delivered")
      .select("id");

    if (error) {
      return appNotice(
        "لم يتم تسجيل التسليم",
        error.message,
        "error"
      );
    }

    if (!data || !data.length) {
      return appNotice(
        "لم يتم التسليم",
        "ربما تم تسجيله من جهاز آخر. حدّث البيانات للتحقق.",
        "warning"
      );
    }

    const logged = await logOperation(
      id,
      "delivered",
      {
        card_type: b.card_type,
        area: b.area,
        delivered_at: now
      }
    );

    await loadBeneficiaries();
    await loadAuditLog();

    if (!logged) {
      await appNotice(
        "تم تسجيل الاستلام مع تنبيه",
        "تم التسليم، لكن تعذر حفظ العملية في سجل العمليات. راجع إعدادات قاعدة البيانات.",
        "warning"
      );
    } else {
      await appNotice(
        "تم تسجيل الاستلام",
        "تم تسجيل تسليم البطاقة بنجاح.",
        "success"
      );
    }

  } else {
    const ok = await appConfirm(
      "تأكيد إلغاء التسليم",
      `هل تريد إلغاء تسليم البطاقة للمستفيد ${b.full_name}؟`,
      "إلغاء التسليم",
      "warning"
    );

    if (!ok) return;

    const { data, error } = await supabase
      .from("beneficiaries")
      .update({
        status: "not_delivered",
        delivered_at: null,
        delivery_source: null,
        updated_at: new Date().toISOString()
      })
      .eq("id", id)
      .eq("status", "delivered")
      .select("id");

    if (error) {
      return appNotice(
        "تعذر إلغاء التسليم",
        error.message,
        "error"
      );
    }

    if (!data || !data.length) {
      return appNotice(
        "تعذر إلغاء التسليم",
        "الحالة تغيرت من جهاز آخر. حدّث البيانات.",
        "warning"
      );
    }

    const logged = await logOperation(
      id,
      "delivery_cancelled",
      {
        previous_delivered_at: b.delivered_at,
        previous_delivery_source: b.delivery_source
      }
    );

    await loadBeneficiaries();
    await loadAuditLog();

    if (!logged) {
      await appNotice(
        "تم إلغاء التسليم مع تنبيه",
        "تم الإلغاء، لكن تعذر تسجيل العملية في سجل العمليات.",
        "warning"
      );
    } else {
      await appNotice(
        "تم إلغاء التسليم",
        "تمت إعادة حالة المستفيد إلى لم يستلم.",
        "success"
      );
    }
  }
}

/* =====================================
   الإحصائيات والبيانات الناقصة
===================================== */

function renderStats() {
  const delivered = allBeneficiaries.filter(
    b => b.status === "delivered"
  );

  $("totalCount").textContent = allBeneficiaries.length;
  $("deliveredCount").textContent = delivered.length;

  $("remainingCount").textContent =
    allBeneficiaries.length - delivered.length;

  $("missingCount").textContent =
    delivered.filter(b =>
      !(b.phone || "").trim() ||
      !(b.address || "").trim()
    ).length;
}

function renderMissing() {
  const items = allBeneficiaries.filter(b =>
    b.status === "delivered" &&
    (
      !(b.phone || "").trim() ||
      !(b.address || "").trim()
    )
  );

  $("missingList").innerHTML = items.length
    ? items.map(b => `
      <li class="missing-item">
        ${esc(b.full_name)} —
        ${
          !(b.phone || "").trim() && !(b.address || "").trim()
            ? "الهاتف والعنوان ناقصان"
            : !(b.phone || "").trim()
              ? "رقم الهاتف ناقص"
              : "العنوان ناقص"
        }
      </li>
    `).join("")
    : "<li>لا توجد بيانات ناقصة للمستفيدين الذين تم تسليمهم.</li>";
}

/* =====================================
   التقرير اليومي
===================================== */

function getReportData() {
  const today = todayLocal();

  const deliveredToday = allBeneficiaries.filter(b =>
    b.status === "delivered" &&
    b.delivery_source === "system" &&
    b.delivered_at &&
    b.delivered_at.slice(0, 10) === today
  );

  const areas = [
    "مصر القديمة",
    "عين الصيرة",
    "أبو السعود"
  ];

  const types = ["تكافل", "كرامة"];

  const remaining = allBeneficiaries.filter(
    b => b.status !== "delivered"
  );

  return {
    today,
    deliveredToday,
    areas,
    types,
    remaining
  };
}

function renderDailyReport() {
  const {
    today,
    deliveredToday,
    areas,
    types,
    remaining
  } = getReportData();

  lastReport = {
    today,
    deliveredToday
  };

  const byArea = areas.map(a =>
    `${a}: ${remaining.filter(b => b.area === a).length}`
  );

  const byType = types.map(t =>
    `${t}: ${remaining.filter(b => b.card_type === t).length}`
  );

  const areaType = areas.map(a =>
    `${a}: ${
      types.map(t =>
        `${t} ${remaining.filter(b =>
          b.area === a && b.card_type === t
        ).length}`
      ).join(" / ")
    }`
  ).join(" | ");

  $("reportOutput").innerHTML = `
    <strong>تاريخ التقرير: ${today}</strong><br>
    تسليمات اليوم: ${deliveredToday.length}
    (تكافل: ${deliveredToday.filter(b => b.card_type === "تكافل").length}،
    كرامة: ${deliveredToday.filter(b => b.card_type === "كرامة").length})
    <br>
    <strong>المتبقي: ${remaining.length}</strong><br>
    ${byArea.join(" — ")}<br>
    ${byType.join(" — ")}<br>
    ${areaType}
  `;
}

/* =====================================
   النسخ الاحتياطي والتصدير
===================================== */

async function createBackup() {
  if (!allBeneficiaries.length) {
    return appNotice(
      "لا توجد بيانات",
      "حمّل البيانات أولًا قبل إنشاء النسخة الاحتياطية.",
      "warning"
    );
  }

  const payload = {
    system: "منظومة تكافل وكرامة",
    created_at: new Date().toISOString(),
    count: allBeneficiaries.length,
    beneficiaries: allBeneficiaries
  };

  downloadFile(
    `takaful-karama-backup-${todayLocal()}.json`,
    JSON.stringify(payload, null, 2)
  );

  await appNotice(
    "تم إنشاء النسخة الاحتياطية",
    "تم تنزيل نسخة محلية. احتفظ بها في مكان آمن ولا ترسلها لغير المصرح لهم.",
    "success"
  );
}

async function exportBeneficiaries() {
  if (!allBeneficiaries.length) {
    return appNotice(
      "لا توجد بيانات للتصدير",
      "حدّث البيانات أولًا.",
      "warning"
    );
  }

  const fields = [
    ["الاسم", "full_name"],
    ["الرقم القومي", "national_id"],
    ["الهاتف", "phone"],
    ["العنوان", "address"],
    ["نوع البطاقة", "card_type"],
    ["المنطقة", "area"],
    ["الحالة", "status"],
    ["تاريخ التسليم", "delivered_at"],
    ["مصدر التسليم", "delivery_source"],
    ["تاريخ التسليم التاريخي", "historical_delivery_date"]
  ];

  const csv = "\uFEFF" + [
    fields.map(x => csvCell(x[0])).join(","),
    ...allBeneficiaries.map(b =>
      fields.map(x => csvCell(b[x[1]])).join(",")
    )
  ].join("\r\n");

  downloadFile(
    `beneficiaries-${todayLocal()}.csv`,
    csv,
    "text/csv;charset=utf-8"
  );

  await appNotice(
    "تم التصدير",
    "تم تجهيز ملف CSV ويمكن فتحه باستخدام Excel.",
    "success"
  );
}

/* =====================================
   سجل العمليات
===================================== */

async function loadAuditLog() {
  const { data, error } = await supabase
    .from("operation_log")
    .select("id,beneficiary_id,operation_type,details,created_at")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    $("auditList").innerHTML =
      `<li>تعذر تحميل سجل العمليات. تأكد من تشغيل تحديث قاعدة البيانات. (${esc(error.message)})</li>`;
    return;
  }

  const names = new Map(
    allBeneficiaries.map(b => [b.id, b.full_name])
  );

  $("auditList").innerHTML = (data || []).length
    ? data.map(x => `
      <li class="missing-item">
        <strong>${esc(auditLabel(x.operation_type))}</strong>
        — ${esc(names.get(x.beneficiary_id) || "سجل مستفيد")}
        — ${new Date(x.created_at).toLocaleString("ar-EG")}
      </li>
    `).join("")
    : "<li>لا توجد عمليات مسجلة حتى الآن.</li>";
}

function auditLabel(t) {
  return ({
    delivered: "تسجيل تسليم",
    delivery_cancelled: "إلغاء تسليم",
    update_contact: "تعديل بيانات اتصال",
    complete_contact_before_delivery: "استكمال بيانات قبل التسليم"
  })[t] || t;
}

/* =====================================
   استعادة الجلسة
===================================== */

if (configured) {
  supabase.auth.getSession().then(({ data }) => {
    if (data.session) {
      showApp();
    }
  });
}
