(() => {
  'use strict';

  /* ==========================================================================
     DEFINICIONES Y CONSTANTES
     ========================================================================== */

  const MATERIAS = [
    { id: 'laboral', nombre: 'Laboral' },
    { id: 'civil', nombre: 'Civil y Comercial' },
    { id: 'familia', nombre: 'Familia' },
    { id: 'penal', nombre: 'Penal' },
    { id: 'art', nombre: 'ART' },
    { id: 'administrativo', nombre: 'Administrativo' },
    { id: 'extrajudicial', nombre: 'Extrajudicial' }
  ];

  const MATERIA_IDS = new Set(MATERIAS.map((m) => m.id));
  const MATERIA_MAP = Object.fromEntries(MATERIAS.map((m) => [m.id, m.nombre]));

  const PRIORIDAD_RANK = { alta: 0, media: 1, baja: 2 };
  const PRIORIDAD_LABEL = { alta: 'Alta', media: 'Media', baja: 'Baja' };

  const LOCAL_STORAGE_KEY = 'gestor_tareas_estudio_juridico_v1';
  const LOCAL_AUDIENCIAS_KEY = 'gestor_audiencias_estudio_juridico_v1';
  const LOCAL_DEUDAS_KEY = 'gestor_deudas_estudio_juridico_v1';
  const ACTIVE_TAB_KEY = 'gestor_tareas_materia_activa';
  const SIDEBAR_COLLAPSED_KEY = 'gestor_estudio_sidebar_collapsed';
  const LAST_NOTIF_DATE_KEY = 'gestor_estudio_last_notif_date';
  const COLLECTION_NAME = window.FIRESTORE_COLLECTION || 'tareas_juridicas';
  const AUDIENCIAS_COLLECTION = window.FIRESTORE_AUDIENCIAS_COLLECTION || 'audiencias_juridicas';
  const DEUDAS_COLLECTION = window.FIRESTORE_DEUDAS_COLLECTION || 'deudas_juridicas';
  const PERIODICIDAD_LABEL = {
    mensual: 'Mensual',
    quincenal: 'Quincenal',
    semanal: 'Semanal'
  };
  const STUDIO_PRINT_HEADER = 'Estudio Jurídico  — Saavedra N° 11, Junín (Bs. As.) — ';
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  /* ==========================================================================
     ESTADO GLOBAL DE LA APLICACIÓN
     ========================================================================== */

  const savedTab = (() => {
    try {
      const rawVal = sessionStorage.getItem(ACTIVE_TAB_KEY);
      const val = rawVal === 'previsional' ? 'art' : rawVal;
      return MATERIA_IDS.has(val) ? val : 'laboral';
    } catch (_) {
      return 'laboral';
    }
  })();

  const savedSidebarCollapsed = (() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch (_) {
      return false;
    }
  })();

  const todayInit = new Date();

  const state = {
    tasks: [],
    audiencias: [],
    deudas: [],
    audienciasLoaded: false,
    audienciasError: false,
    deudasError: false,
    activeView: 'tareas', // 'tareas' | 'audiencias' | 'deudas'
    activeMateria: savedTab,
    sidebarCollapsed: savedSidebarCollapsed,
    audienciasFilter: 'proximas', // 'proximas' | 'realizadas'
    audienciasTypeFilter: 'todos', // 'todos' | 'audiencia' | 'vencimiento'
    deudasFilter: 'activos', // 'activos' | 'completados' | 'todos'
    deudasSearch: '',
    expandedDeudas: new Set(), // Colapsados por defecto
    printContext: null, // { type: 'recibo', deudaId, cuotaNum } | { type: 'resumen', deudaId }
    calendarYear: todayInit.getFullYear(),
    calendarMonth: todayInit.getMonth(),
    selectedCalendarDate: null, // 'YYYY-MM-DD' | null
    searchQuery: '',
    historySearch: '',
    historyFilter: 'todas',
    mode: 'initializing', // 'firestore' | 'local'
    cloudStatus: 'local', // 'connected' | 'local' | 'offline' | 'error'
    cloudMessage: '',
    db: null,
    unsubscribe: null,
    unsubscribeAudiencias: null,
    unsubscribeDeudas: null,
    isOnline: navigator.onLine
  };

  /* ==========================================================================
     REFERENCIAS AL DOM
     ========================================================================== */

  const dom = {
    appLayout: document.getElementById('appLayout'),
    sidebarBackdrop: document.getElementById('sidebarBackdrop'),
    appSidebar: document.getElementById('appSidebar'),
    sidebarCollapseBtn: document.getElementById('sidebarCollapseBtn'),
    mobileMenuBtn: document.getElementById('mobileMenuBtn'),
    headerViewTitle: document.getElementById('headerViewTitle'),

    cloudStatusBtn: document.getElementById('cloudStatusBtn'),
    cloudStatusLabel: document.getElementById('cloudStatusLabel'),
    searchInput: document.getElementById('searchInput'),
    searchCount: document.getElementById('searchCount'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    enableNotifBtn: document.getElementById('enableNotifBtn'),
    enableNotifLabel: document.getElementById('enableNotifLabel'),
    audienciasWeekBadge: document.getElementById('audienciasWeekBadge'),
    deudasActiveBadge: document.getElementById('deudasActiveBadge'),
    openHistoryBtn: document.getElementById('openHistoryBtn'),
    historyCountBadge: document.getElementById('historyCountBadge'),
    openBackupBtn: document.getElementById('openBackupBtn'),

    alertBanner: document.getElementById('alertBanner'),
    alertBannerTitle: document.getElementById('alertBannerTitle'),
    alertBannerMessage: document.getElementById('alertBannerMessage'),
    alertConfigBtn: document.getElementById('alertConfigBtn'),
    alertDismissBtn: document.getElementById('alertDismissBtn'),

    todayAgendaBanner: document.getElementById('todayAgendaBanner'),
    todayAgendaTitle: document.getElementById('todayAgendaTitle'),
    todayAgendaMessage: document.getElementById('todayAgendaMessage'),
    goToAudienciasBannerBtn: document.getElementById('goToAudienciasBannerBtn'),

    tasksView: document.getElementById('tasksView'),
    audienciasView: document.getElementById('audienciasView'),
    deudasView: document.getElementById('deudasView'),
    deudasTopSummary: document.getElementById('deudasTopSummary'),
    newDeudaBtn: document.getElementById('newDeudaBtn'),
    deudasQuickSearchInput: document.getElementById('deudasQuickSearchInput'),
    clearDeudasSearchBtn: document.getElementById('clearDeudasSearchBtn'),
    expandAllDeudasBtn: document.getElementById('expandAllDeudasBtn'),
    collapseAllDeudasBtn: document.getElementById('collapseAllDeudasBtn'),
    deudasGlobalSummaryBar: document.getElementById('deudasGlobalSummaryBar'),
    deudasGlobalLabel: document.getElementById('deudasGlobalLabel'),
    deudasKpiTotal: document.getElementById('deudasKpiTotal'),
    deudasKpiCobrado: document.getElementById('deudasKpiCobrado'),
    deudasKpiSaldo: document.getElementById('deudasKpiSaldo'),
    deudasList: document.getElementById('deudasList'),
    audienciasTopSummary: document.getElementById('audienciasTopSummary'),
    calendarMonthLabel: document.getElementById('calendarMonthLabel'),
    calendarTodayBtn: document.getElementById('calendarTodayBtn'),
    calendarPrevBtn: document.getElementById('calendarPrevBtn'),
    calendarNextBtn: document.getElementById('calendarNextBtn'),
    calendarGrid: document.getElementById('calendarGrid'),
    clearCalendarDateBtn: document.getElementById('clearCalendarDateBtn'),
    audienciasListTitle: document.getElementById('audienciasListTitle'),
    audienciasListCount: document.getElementById('audienciasListCount'),
    newAudienciaPanelBtn: document.getElementById('newAudienciaPanelBtn'),
    newVencimientoBtn: document.getElementById('newVencimientoBtn'),
    audienciasDateBanner: document.getElementById('audienciasDateBanner'),
    audienciasDateBannerText: document.getElementById('audienciasDateBannerText'),
    showAllAudienciasBtn: document.getElementById('showAllAudienciasBtn'),
    audienciasList: document.getElementById('audienciasList'),

    urgentForm: document.getElementById('urgentForm'),
    urgentInput: document.getElementById('urgentInput'),
    urgentList: document.getElementById('urgentList'),
    radarCountBadge: document.getElementById('radarCountBadge'),

    materiasTabs: document.getElementById('materiasTabs'),
    materiaPanel: document.getElementById('materiaPanel'),

    taskModal: document.getElementById('taskModal'),
    taskModalTitle: document.getElementById('taskModalTitle'),
    taskModalSubtitle: document.getElementById('taskModalSubtitle'),
    taskForm: document.getElementById('taskForm'),
    taskIdInput: document.getElementById('taskIdInput'),
    taskTipoInput: document.getElementById('taskTipoInput'),
    taskMateriaInput: document.getElementById('taskMateriaInput'),
    taskCaratulaLabel: document.getElementById('taskCaratulaLabel'),
    taskCaratulaInput: document.getElementById('taskCaratulaInput'),
    taskAccionGroup: document.getElementById('taskAccionGroup'),
    taskAccionInput: document.getElementById('taskAccionInput'),
    taskEstadoGroup: document.getElementById('taskEstadoGroup'),
    taskPrioridadGroup: document.getElementById('taskPrioridadGroup'),
    taskSubmitBtn: document.getElementById('taskSubmitBtn'),

    audienciaModal: document.getElementById('audienciaModal'),
    audienciaModalTitle: document.getElementById('audienciaModalTitle'),
    audienciaForm: document.getElementById('audienciaForm'),
    audIdInput: document.getElementById('audIdInput'),
    audFechaInput: document.getElementById('audFechaInput'),
    audHoraInput: document.getElementById('audHoraInput'),
    audCaratulaInput: document.getElementById('audCaratulaInput'),
    audTipoInput: document.getElementById('audTipoInput'),
    audEnlaceGroup: document.getElementById('audEnlaceGroup'),
    audEnlaceInput: document.getElementById('audEnlaceInput'),
    audSubmitBtn: document.getElementById('audSubmitBtn'),

    vencimientoModal: document.getElementById('vencimientoModal'),
    vencimientoModalTitle: document.getElementById('vencimientoModalTitle'),
    vencimientoForm: document.getElementById('vencimientoForm'),
    vencIdInput: document.getElementById('vencIdInput'),
    vencCaratulaInput: document.getElementById('vencCaratulaInput'),
    vencDetalleInput: document.getElementById('vencDetalleInput'),
    vencInicioInput: document.getElementById('vencInicioInput'),
    vencDiasInput: document.getElementById('vencDiasInput'),
    vencFechaFinalInput: document.getElementById('vencFechaFinalInput'),
    vencCalcHint: document.getElementById('vencCalcHint'),
    vencSubmitBtn: document.getElementById('vencSubmitBtn'),

    deudaModal: document.getElementById('deudaModal'),
    deudaModalTitle: document.getElementById('deudaModalTitle'),
    deudaForm: document.getElementById('deudaForm'),
    deudaIdInput: document.getElementById('deudaIdInput'),
    deudaClienteInput: document.getElementById('deudaClienteInput'),
    deudaConceptoInput: document.getElementById('deudaConceptoInput'),
    deudaPlanSetupFields: document.getElementById('deudaPlanSetupFields'),
    deudaMontoInput: document.getElementById('deudaMontoInput'),
    deudaCuotasInput: document.getElementById('deudaCuotasInput'),
    deudaInicioInput: document.getElementById('deudaInicioInput'),
    deudaPeriodicidadInput: document.getElementById('deudaPeriodicidadInput'),
    deudaPreviewBox: document.getElementById('deudaPreviewBox'),
    deudaSubmitBtn: document.getElementById('deudaSubmitBtn'),

    pagoModal: document.getElementById('pagoModal'),
    pagoModalSubtitle: document.getElementById('pagoModalSubtitle'),
    pagoModalTitle: document.getElementById('pagoModalTitle'),
    pagoForm: document.getElementById('pagoForm'),
    pagoDeudaIdInput: document.getElementById('pagoDeudaIdInput'),
    pagoCuotaNumInput: document.getElementById('pagoCuotaNumInput'),
    pagoModeInput: document.getElementById('pagoModeInput'),
    pagoSummaryBox: document.getElementById('pagoSummaryBox'),
    pagoMontoInput: document.getElementById('pagoMontoInput'),
    pagoExcedentePreview: document.getElementById('pagoExcedentePreview'),
    pagoFechaInput: document.getElementById('pagoFechaInput'),
    pagoMedioInput: document.getElementById('pagoMedioInput'),
    pagoNotaInput: document.getElementById('pagoNotaInput'),

    cuotaEditModal: document.getElementById('cuotaEditModal'),
    cuotaEditSubtitle: document.getElementById('cuotaEditSubtitle'),
    cuotaEditModalTitle: document.getElementById('cuotaEditModalTitle'),
    cuotaEditForm: document.getElementById('cuotaEditForm'),
    cuotaEditDeudaIdInput: document.getElementById('cuotaEditDeudaIdInput'),
    cuotaEditNumInput: document.getElementById('cuotaEditNumInput'),
    cuotaEditMontoInput: document.getElementById('cuotaEditMontoInput'),
    cuotaEditFechaInput: document.getElementById('cuotaEditFechaInput'),

    printModal: document.getElementById('printModal'),
    printModalTitle: document.getElementById('printModalTitle'),
    printReceiptToolbar: document.getElementById('printReceiptToolbar'),
    printReciboNumInput: document.getElementById('printReciboNumInput'),
    printNowBtn: document.getElementById('printNowBtn'),
    printableDocument: document.getElementById('printableDocument'),

    historyModal: document.getElementById('historyModal'),
    historySearchInput: document.getElementById('historySearchInput'),
    historyFilterSelect: document.getElementById('historyFilterSelect'),
    historyList: document.getElementById('historyList'),
    historySummary: document.getElementById('historySummary'),

    backupModal: document.getElementById('backupModal'),
    backupStatsText: document.getElementById('backupStatsText'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    triggerImportBtn: document.getElementById('triggerImportBtn'),
    importJsonInput: document.getElementById('importJsonInput'),

    cloudModal: document.getElementById('cloudModal'),
    cloudDetailBox: document.getElementById('cloudDetailBox'),

    toastContainer: document.getElementById('toastContainer')
  };

  /* ==========================================================================
     UTILIDADES
     ========================================================================== */

  function generateId(prefix = 'tarea') {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now()}_${rand}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getLocalDateStr(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseDateStr(dateStr) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr ?? '').trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return { y, m, d };
  }

  function diffCalendarDays(targetDateStr, baseDateStr = getLocalDateStr()) {
    const t = parseDateStr(targetDateStr);
    const b = parseDateStr(baseDateStr);
    if (!t || !b) return 0;
    const utcTarget = Date.UTC(t.y, t.m - 1, t.d);
    const utcBase = Date.UTC(b.y, b.m - 1, b.d);
    return Math.round((utcTarget - utcBase) / MS_PER_DAY);
  }

  function formatAudienciaDateShort(dateStr) {
    const parts = parseDateStr(dateStr);
    if (!parts) return dateStr;
    const date = new Date(parts.y, parts.m - 1, parts.d);
    return date.toLocaleDateString('es-AR', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit'
    });
  }

  function formatAudienciaDateLong(dateStr) {
    const parts = parseDateStr(dateStr);
    if (!parts) return dateStr;
    const date = new Date(parts.y, parts.m - 1, parts.d);
    return date.toLocaleDateString('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  function addBusinessDays(startDateStr, businessDays) {
    const parts = parseDateStr(startDateStr);
    if (!parts) return getLocalDateStr();
    const total = Math.max(1, parseInt(businessDays, 10) || 1);
    const cursor = new Date(parts.y, parts.m - 1, parts.d);
    let added = 0;

    while (added < total) {
      cursor.setDate(cursor.getDate() + 1);
      const dayOfWeek = cursor.getDay(); // 0 = Dom, 6 = Sáb
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        added += 1;
      }
    }

    return getLocalDateStr(cursor);
  }

  function isValidHttpUrl(text) {
    return /^https?:\/\/\S+$/i.test(String(text ?? '').trim());
  }

  function sanitizeAudiencia(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const tipo = raw.tipo === 'vencimiento' ? 'vencimiento' : 'audiencia';
    const fecha = String(raw.fecha ?? '').trim();
    if (!parseDateStr(fecha)) return null;

    const caratula = String(raw.caratula ?? '').trim();
    const realizada = Boolean(raw.realizada);
    const createdAt = normalizeTimestamp(raw.createdAt, Date.now());
    const updatedAt = normalizeTimestamp(raw.updatedAt, createdAt);
    const completedAt = realizada ? normalizeTimestamp(raw.completedAt, updatedAt) : null;

    if (tipo === 'vencimiento') {
      const detalle = String(raw.detalle ?? raw.tipoOrganismo ?? '').trim();
      if (!caratula && !detalle) return null;

      const fechaInicio = parseDateStr(raw.fechaInicio) ? String(raw.fechaInicio).trim() : fecha;
      const diasHabiles = Math.max(1, parseInt(raw.diasHabiles, 10) || 5);
      const autoDate = addBusinessDays(fechaInicio, diasHabiles);
      const fechaAjustadaManual = typeof raw.fechaAjustadaManual === 'boolean'
        ? raw.fechaAjustadaManual
        : (fecha !== autoDate);

      return {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId('venc'),
        tipo: 'vencimiento',
        fecha,
        hora: '',
        caratula: caratula || detalle,
        detalle: caratula ? detalle : '',
        tipoOrganismo: caratula ? detalle : '',
        fechaInicio,
        diasHabiles,
        fechaAjustadaManual,
        modalidad: 'presencial',
        enlaceSala: '',
        realizada,
        createdAt,
        updatedAt,
        completedAt
      };
    }

    const rawHora = String(raw.hora ?? '09:00').trim();
    const hora = /^\d{2}:\d{2}$/.test(rawHora) ? rawHora : '09:00';
    const tipoOrganismo = String(raw.tipoOrganismo ?? raw.detalle ?? '').trim();

    if (!caratula && !tipoOrganismo) return null;

    const modalidad = raw.modalidad === 'virtual' ? 'virtual' : 'presencial';
    const enlaceSala = modalidad === 'virtual' ? String(raw.enlaceSala ?? '').trim() : '';

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId('aud'),
      tipo: 'audiencia',
      fecha,
      hora,
      caratula: caratula || tipoOrganismo,
      tipoOrganismo: caratula ? tipoOrganismo : '',
      detalle: '',
      fechaInicio: null,
      diasHabiles: null,
      fechaAjustadaManual: false,
      modalidad,
      enlaceSala,
      realizada,
      createdAt,
      updatedAt,
      completedAt
    };
  }

  function getUpcoming7DaysCount() {
    const todayStr = getLocalDateStr();
    return state.audiencias.filter((aud) => {
      if (aud.realizada) return false;
      const diff = diffCalendarDays(aud.fecha, todayStr);
      return diff >= 0 && diff <= 7;
    }).length;
  }

  function getTodayAndTomorrowAgenda() {
    const todayStr = getLocalDateStr();
    const todayItems = [];
    const tomorrowItems = [];

    state.audiencias.forEach((item) => {
      if (item.realizada) return;
      const diff = diffCalendarDays(item.fecha, todayStr);
      if (diff === 0) todayItems.push(item);
      else if (diff === 1) tomorrowItems.push(item);
    });

    const sortChrono = (a, b) => `${a.fecha} ${a.hora || '00:00'}`.localeCompare(`${b.fecha} ${b.hora || '00:00'}`);
    todayItems.sort(sortChrono);
    tomorrowItems.sort(sortChrono);

    return { todayItems, tomorrowItems };
  }

  function formatEventMixSummary(items) {
    const auds = items.filter((i) => i.tipo !== 'vencimiento').length;
    const vencs = items.filter((i) => i.tipo === 'vencimiento').length;
    const parts = [];
    if (auds > 0) parts.push(`${auds} ${auds === 1 ? 'audiencia' : 'audiencias'}`);
    if (vencs > 0) parts.push(`${vencs} ${vencs === 1 ? 'vencimiento' : 'vencimientos'}`);
    return parts.join(' y ');
  }

  function roundMoney(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100) / 100;
  }

  function formatCurrency(val) {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(roundMoney(val));
  }

  function addCalendarDays(startDateStr, days) {
    const parts = parseDateStr(startDateStr);
    if (!parts) return getLocalDateStr();
    const d = new Date(parts.y, parts.m - 1, parts.d + days);
    return getLocalDateStr(d);
  }

  function addMonthsClamped(startDateStr, monthsToAdd) {
    const parts = parseDateStr(startDateStr);
    if (!parts) return getLocalDateStr();
    const targetMonthIndex = (parts.m - 1) + monthsToAdd;
    const targetYear = parts.y + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const maxDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const clampedDay = Math.min(parts.d, maxDay);
    return `${targetYear}-${pad2(normalizedMonth + 1)}-${pad2(clampedDay)}`;
  }

  function generateCuotas(montoTotal, cantidadCuotas, fechaInicio, periodicidad) {
    const count = Math.max(1, Math.min(120, parseInt(cantidadCuotas, 10) || 1));
    const totalCents = Math.max(1, Math.round(roundMoney(montoTotal) * 100));
    const baseCents = Math.floor(totalCents / count);
    const remainderCents = totalCents - baseCents * count;
    const startStr = parseDateStr(fechaInicio) ? fechaInicio : getLocalDateStr();

    const cuotas = [];
    for (let i = 1; i <= count; i += 1) {
      const cents = i === count ? baseCents + remainderCents : baseCents;
      let fechaVenc = startStr;
      if (i > 1) {
        if (periodicidad === 'semanal') fechaVenc = addCalendarDays(startStr, (i - 1) * 7);
        else if (periodicidad === 'quincenal') fechaVenc = addCalendarDays(startStr, (i - 1) * 15);
        else fechaVenc = addMonthsClamped(startStr, i - 1);
      }

      cuotas.push({
        numero: i,
        fechaVencimiento: fechaVenc,
        monto: cents / 100,
        montoPagado: 0,
        montoRecibido: 0,
        excedenteAplicado: 0,
        saldoAFavor: 0,
        notaImputacion: '',
        imputaciones: [],
        pagada: false,
        fechaPago: null,
        medioPago: '',
        nota: '',
        numeroRecibo: ''
      });
    }
    return cuotas;
  }

  function sanitizeImputaciones(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const cuotaDestino = parseInt(item.cuotaDestino, 10);
        const monto = roundMoney(item.monto);
        if (!cuotaDestino || cuotaDestino < 1 || monto <= 0) return null;
        return {
          cuotaDestino,
          monto,
          cancelada: Boolean(item.cancelada)
        };
      })
      .filter(Boolean);
  }

  function sanitizeCuota(raw, fallbackNum) {
    if (!raw || typeof raw !== 'object') return null;
    const numero = Math.max(1, parseInt(raw.numero, 10) || fallbackNum);
    const monto = Math.max(0.01, roundMoney(raw.monto));
    const rawPagado = Math.max(0, roundMoney(raw.montoPagado));
    const pagada = Boolean(raw.pagada) || rawPagado >= monto - 0.005;
    const montoPagado = pagada && rawPagado === 0 ? monto : Math.min(rawPagado, monto);
    const rawRecibido = Math.max(0, roundMoney(raw.montoRecibido));
    const montoRecibido = rawRecibido > 0 ? rawRecibido : montoPagado;
    const excedenteAplicado = Math.max(0, roundMoney(raw.excedenteAplicado));
    const saldoAFavor = Math.max(0, roundMoney(raw.saldoAFavor));
    const imputaciones = sanitizeImputaciones(raw.imputaciones);
    const notaImputacion = String(raw.notaImputacion ?? '').trim();
    const fechaVencimiento = parseDateStr(raw.fechaVencimiento) ? String(raw.fechaVencimiento).trim() : getLocalDateStr();
    const fechaPago = (pagada || montoPagado > 0 || montoRecibido > 0) && parseDateStr(raw.fechaPago)
      ? String(raw.fechaPago).trim()
      : null;

    return {
      numero,
      fechaVencimiento,
      monto,
      montoPagado,
      montoRecibido,
      excedenteAplicado,
      saldoAFavor,
      notaImputacion,
      imputaciones,
      pagada: montoPagado >= monto - 0.005,
      fechaPago,
      medioPago: String(raw.medioPago ?? '').trim(),
      nota: String(raw.nota ?? '').trim(),
      numeroRecibo: String(raw.numeroRecibo ?? '').trim()
    };
  }

  function buildImputacionNote(imputaciones, saldoAFavor = 0) {
    const parts = [];
    if (Array.isArray(imputaciones) && imputaciones.length > 0) {
      const segs = imputaciones.map((imp) => (
        imp.cancelada
          ? `${formatCurrency(imp.monto)} (Cuota ${imp.cuotaDestino})`
          : `${formatCurrency(imp.monto)} a cuenta de Cuota ${imp.cuotaDestino}`
      ));
      const joined = segs.length === 1
        ? segs[0]
        : `${segs.slice(0, -1).join(', ')} y ${segs[segs.length - 1]}`;
      parts.push(`Incluye ${joined}`);
    }
    if (saldoAFavor > 0.005) {
      parts.push(`Saldo a favor del cliente: ${formatCurrency(saldoAFavor)}`);
    }
    return parts.join(' · ');
  }

  function revertCuotaPaymentInList(cuotasList, cuotaNum) {
    const target = cuotasList.find((c) => c.numero === cuotaNum);
    if (!target) return;

    // Revertimos cualquier excedente que esta cuota haya imputado a otras cuotas
    if (Array.isArray(target.imputaciones) && target.imputaciones.length > 0) {
      target.imputaciones.forEach((imp) => {
        const dest = cuotasList.find((c) => c.numero === imp.cuotaDestino);
        if (!dest) return;
        dest.montoPagado = Math.max(0, roundMoney(dest.montoPagado - imp.monto));
        dest.pagada = dest.montoPagado >= dest.monto - 0.005;
        if (dest.montoPagado <= 0.005) {
          dest.montoPagado = 0;
          dest.montoRecibido = 0;
          dest.pagada = false;
          dest.fechaPago = null;
          dest.medioPago = '';
          dest.notaImputacion = '';
        } else if (dest.notaImputacion && dest.notaImputacion.includes(`Cuota ${cuotaNum}`)) {
          dest.notaImputacion = '';
        }
      });
    }

    target.montoPagado = 0;
    target.montoRecibido = 0;
    target.excedenteAplicado = 0;
    target.saldoAFavor = 0;
    target.notaImputacion = '';
    target.imputaciones = [];
    target.pagada = false;
    target.fechaPago = null;
    target.medioPago = '';
    target.nota = '';
  }

  function applyPaymentWithOverpayment(cuotasOrig, cuotaNum, importe, meta, mode = 'add') {
    const list = cuotasOrig.map((c) => ({
      ...c,
      imputaciones: Array.isArray(c.imputaciones) ? c.imputaciones.map((x) => ({ ...x })) : []
    }));

    if (mode === 'edit') {
      revertCuotaPaymentInList(list, cuotaNum);
    }

    const target = list.find((c) => c.numero === cuotaNum);
    if (!target) return { cuotas: list, newImputaciones: [], saldoAFavor: 0 };

    const prevPagado = roundMoney(target.montoPagado);
    const remainingHere = Math.max(0, roundMoney(target.monto - prevPagado));
    const appliedHere = Math.min(remainingHere, importe);
    let excedente = Math.max(0, roundMoney(importe - appliedHere));

    target.montoPagado = roundMoney(prevPagado + appliedHere);
    target.pagada = target.montoPagado >= target.monto - 0.005;
    if (target.pagada) target.montoPagado = target.monto;

    const prevRecibido = mode === 'edit' ? 0 : roundMoney(target.montoRecibido || prevPagado);
    target.montoRecibido = roundMoney(prevRecibido + importe);
    target.fechaPago = meta.fechaPago;
    target.medioPago = meta.medioPago;
    target.nota = meta.nota;
    target.numeroRecibo = target.numeroRecibo || meta.numeroRecibo;

    const newImputaciones = [];
    if (excedente > 0.005) {
      // Imputamos primero a cuotas siguientes en orden cronológico; si aún sobra, a anteriores impagas
      const candidates = [
        ...list.filter((c) => c.numero > cuotaNum).sort((a, b) => a.numero - b.numero),
        ...list.filter((c) => c.numero < cuotaNum).sort((a, b) => a.numero - b.numero)
      ];

      for (const dest of candidates) {
        if (excedente <= 0.005) break;
        const need = Math.max(0, roundMoney(dest.monto - dest.montoPagado));
        if (need <= 0.005) continue;

        const applyAmt = Math.min(need, excedente);
        dest.montoPagado = roundMoney(dest.montoPagado + applyAmt);
        dest.pagada = dest.montoPagado >= dest.monto - 0.005;
        if (dest.pagada) dest.montoPagado = dest.monto;
        if (!dest.fechaPago) dest.fechaPago = meta.fechaPago;
        if (!dest.medioPago && meta.medioPago) dest.medioPago = meta.medioPago;
        dest.notaImputacion = dest.pagada
          ? `Cubierta con excedente de Cuota ${cuotaNum}`
          : `${formatCurrency(applyAmt)} a cuenta (excedente de Cuota ${cuotaNum})`;

        newImputaciones.push({
          cuotaDestino: dest.numero,
          monto: applyAmt,
          cancelada: dest.pagada
        });
        excedente = roundMoney(excedente - applyAmt);
      }

      // Combinamos imputaciones previas y nuevas sobre la cuota origen
      const mergedMap = new Map();
      (target.imputaciones || []).forEach((imp) => {
        mergedMap.set(imp.cuotaDestino, { ...imp });
      });
      newImputaciones.forEach((imp) => {
        const prev = mergedMap.get(imp.cuotaDestino);
        if (prev) {
          prev.monto = roundMoney(prev.monto + imp.monto);
          prev.cancelada = imp.cancelada;
        } else {
          mergedMap.set(imp.cuotaDestino, { ...imp });
        }
      });

      target.imputaciones = Array.from(mergedMap.values()).sort((a, b) => a.cuotaDestino - b.cuotaDestino);
      target.excedenteAplicado = roundMoney(target.imputaciones.reduce((s, x) => s + x.monto, 0));
      target.saldoAFavor = roundMoney((target.saldoAFavor || 0) + excedente);
      target.notaImputacion = buildImputacionNote(target.imputaciones, target.saldoAFavor);
    }

    return {
      cuotas: list,
      newImputaciones,
      saldoAFavor: excedente
    };
  }

  function sanitizeDeuda(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const cliente = String(raw.cliente ?? raw.caratula ?? '').trim();
    const concepto = String(raw.concepto ?? '').trim();
    if (!cliente && !concepto) return null;

    const periodicidad = ['mensual', 'quincenal', 'semanal'].includes(raw.periodicidad)
      ? raw.periodicidad
      : 'mensual';
    const fechaInicio = parseDateStr(raw.fechaInicio) ? String(raw.fechaInicio).trim() : getLocalDateStr();

    let cuotas = Array.isArray(raw.cuotas)
      ? raw.cuotas.map((c, idx) => sanitizeCuota(c, idx + 1)).filter(Boolean)
      : [];

    if (cuotas.length === 0) {
      const fallbackTotal = Math.max(1, roundMoney(raw.montoTotal));
      const fallbackCount = Math.max(1, parseInt(raw.cantidadCuotas, 10) || 1);
      cuotas = generateCuotas(fallbackTotal, fallbackCount, fechaInicio, periodicidad);
    }

    cuotas.sort((a, b) => a.numero - b.numero);
    const montoTotal = roundMoney(cuotas.reduce((sum, c) => sum + c.monto, 0));
    const createdAt = normalizeTimestamp(raw.createdAt, Date.now());
    const updatedAt = normalizeTimestamp(raw.updatedAt, createdAt);

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId('deuda'),
      cliente: cliente || concepto,
      concepto: cliente ? (concepto || 'Honorarios') : 'Honorarios',
      montoTotal,
      cantidadCuotas: cuotas.length,
      fechaInicio,
      periodicidad,
      cuotas,
      createdAt,
      updatedAt
    };
  }

  function computeDeudaMetrics(plan) {
    const cuotas = Array.isArray(plan.cuotas) ? plan.cuotas : [];
    const total = roundMoney(cuotas.reduce((acc, c) => acc + roundMoney(c.monto), 0));
    const cobrado = roundMoney(cuotas.reduce((acc, c) => acc + roundMoney(c.montoPagado) + roundMoney(c.saldoAFavor || 0), 0));
    const saldo = Math.max(0, roundMoney(total - cobrado));
    const totalCuotas = cuotas.length;
    const pagadasCount = cuotas.filter((c) => c.pagada).length;
    const parcialesCount = cuotas.filter((c) => !c.pagada && c.montoPagado > 0).length;
    const progresoPct = total > 0 ? Math.min(100, Math.round((cobrado / total) * 100)) : 0;
    const completado = totalCuotas > 0 && (pagadasCount === totalCuotas || saldo <= 0.005);

    return {
      total,
      cobrado,
      saldo,
      totalCuotas,
      pagadasCount,
      parcialesCount,
      progresoPct,
      completado
    };
  }

  function generateReceiptNumber(plan, cuotaNum) {
    const year = new Date().getFullYear();
    const shortTag = String(plan.id || '').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase() || '0001';
    return `R-${year}-${shortTag}-C${pad2(cuotaNum)}`;
  }

  function formatDateSlash(dateStr) {
    const parts = parseDateStr(dateStr);
    if (!parts) return dateStr || '—';
    return `${pad2(parts.d)}/${pad2(parts.m)}/${parts.y}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(str) {
    return String(str ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function highlightMatch(text, query) {
    const safeText = escapeHtml(text);
    const cleanQuery = query.trim();
    if (!cleanQuery) return safeText;

    const normText = normalizeText(text);
    const normQuery = normalizeText(cleanQuery);
    if (!normQuery) return safeText;

    const index = normText.indexOf(normQuery);
    if (index === -1) return safeText;

    // Reconstruimos preservando caracteres originales aproximando por índices seguros
    const raw = String(text ?? '');
    const before = escapeHtml(raw.slice(0, index));
    const match = escapeHtml(raw.slice(index, index + cleanQuery.length));
    const after = escapeHtml(raw.slice(index + cleanQuery.length));
    return `${before}<mark class="search-hl">${match}</mark>${after}`;
  }

  function normalizeTimestamp(val, fallback = Date.now()) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof val.toMillis === 'function') return val.toMillis();
    if (val && typeof val.seconds === 'number') return val.seconds * 1000;
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return fallback;
  }

  function normalizePrioridad(val) {
    const clean = String(val ?? '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PRIORIDAD_RANK, clean) ? clean : 'media';
  }

  function compareTasksByPriority(a, b) {
    const rankA = PRIORIDAD_RANK[normalizePrioridad(a.prioridad)];
    const rankB = PRIORIDAD_RANK[normalizePrioridad(b.prioridad)];
    if (rankA !== rankB) return rankA - rankB;
    return b.createdAt - a.createdAt;
  }

  function sanitizeTask(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const tipo = raw.tipo === 'urgente' ? 'urgente' : 'materia';
    const rawMateria = raw.materia === 'previsional' ? 'art' : raw.materia;
    const materia = tipo === 'materia'
      ? (MATERIA_IDS.has(rawMateria) ? rawMateria : 'civil')
      : null;

    const caratula = String(raw.caratula ?? raw.texto ?? '').trim();
    const accion = String(raw.accion ?? '').trim();

    if (!caratula && !accion) return null;

    const estado = raw.estado === 'a_terminar' ? 'a_terminar' : 'pendiente';
    const prioridad = normalizePrioridad(raw.prioridad);
    const completada = Boolean(raw.completada);
    const createdAt = normalizeTimestamp(raw.createdAt, Date.now());
    const updatedAt = normalizeTimestamp(raw.updatedAt, createdAt);
    const completedAt = completada
      ? normalizeTimestamp(raw.completedAt, updatedAt)
      : null;

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId(),
      tipo,
      materia,
      caratula: caratula || accion,
      accion: caratula ? accion : '',
      estado,
      prioridad,
      completada,
      createdAt,
      updatedAt,
      completedAt
    };
  }

  function getDaysElapsed(timestamp) {
    const diff = Date.now() - normalizeTimestamp(timestamp);
    return Math.max(0, Math.floor(diff / MS_PER_DAY));
  }

  function formatAgeInfo(createdAt) {
    const days = getDaysElapsed(createdAt);
    if (days === 0) {
      return { label: 'Cargada hoy', level: 'normal', days };
    }
    if (days === 1) {
      return { label: 'Hace 1 día', level: 'normal', days };
    }
    if (days < 7) {
      return { label: `Hace ${days} días`, level: 'normal', days };
    }
    if (days < 15) {
      return { label: `${days} días · Revisar`, level: 'warn', days };
    }
    return { label: `${days} días · En pausa`, level: 'alert', days };
  }

  function formatDateTime(timestamp) {
    const date = new Date(normalizeTimestamp(timestamp));
    return date.toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatShortDate(timestamp) {
    const date = new Date(normalizeTimestamp(timestamp));
    return date.toLocaleDateString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function showAlertBanner(title, message, isError = false) {
    dom.alertBannerTitle.textContent = title;
    dom.alertBannerMessage.textContent = message;
    dom.alertBanner.classList.toggle('alert-error', isError);
    dom.alertBanner.classList.remove('hidden');
  }

  function hideAlertBanner() {
    dom.alertBanner.classList.add('hidden');
  }

  /* ==========================================================================
     PERSISTENCIA: FIREBASE FIRESTORE + RESPALDO LOCAL AUTOMÁTICO
     ========================================================================== */

  function hasValidFirebaseConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    const required = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
    return required.every((key) => {
      const value = String(cfg[key] ?? '').trim();
      return value.length > 0 && !value.startsWith('TU_') && !value.includes('YOUR_');
    });
  }

  function setCloudStatus(status, label, detailMessage) {
    state.cloudStatus = status;
    state.cloudMessage = detailMessage || label;
    dom.cloudStatusBtn.className = `cloud-status status-${status}`;
    dom.cloudStatusLabel.textContent = label;
    renderCloudModalDetails();
  }

  function explainFirestoreError(error) {
    const code = error && error.code ? String(error.code) : '';
    switch (code) {
      case 'permission-denied':
        return {
          title: 'Permisos insuficientes en Firestore',
          message: 'Firestore rechazó la operación por reglas de seguridad. Revisá las reglas en Firebase Console para habilitar acceso a la colección.'
        };
      case 'unavailable':
        return {
          title: 'Sin conexión con Firestore',
          message: 'No se pudo contactar al servidor en la nube. Verificá tu conexión a internet; los cambios se sincronizarán al reconectar.'
        };
      case 'unauthenticated':
        return {
          title: 'Autenticación requerida en Firestore',
          message: 'Tu base de datos requiere inicio de sesión según sus reglas actuales.'
        };
      case 'not-found':
        return {
          title: 'Base de datos Firestore no encontrada',
          message: 'Verificá que hayas creado Firestore Database en tu proyecto de Firebase y que el projectId sea correcto.'
        };
      case 'failed-precondition':
      case 'invalid-argument':
        return {
          title: 'Configuración o datos de Firestore inválidos',
          message: error.message || 'Revisá las credenciales en firebase-config.js.'
        };
      default:
        return {
          title: 'Error de sincronización con Firestore',
          message: (error && error.message) ? error.message : 'Ocurrió un error inesperado al comunicarse con la nube.'
        };
    }
  }

  function createSeedTasks() {
    const now = Date.now();
    return [
      {
        id: 'demo_urg_1',
        tipo: 'urgente',
        materia: null,
        caratula: 'Gómez, Carlos c/ Logística Sur S.A. - vence plazo de apelación mañana 9:30 hs',
        accion: '',
        estado: 'pendiente',
        completada: false,
        createdAt: now - 1 * MS_PER_DAY,
        updatedAt: now - 1 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_lab_1',
        tipo: 'materia',
        materia: 'laboral',
        caratula: 'Fernández, Lucía c/ Textil Norte S.R.L.',
        accion: 'Revisar liquidación final y presentar demanda con documental adjunta',
        estado: 'a_terminar',
        completada: false,
        createdAt: now - 2 * MS_PER_DAY,
        updatedAt: now - 1 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_lab_2',
        tipo: 'materia',
        materia: 'laboral',
        caratula: 'Benítez, Héctor s/ Despido',
        accion: 'Solicitar turno para audiencia de conciliación en SECLO y notificar al cliente',
        estado: 'pendiente',
        completada: false,
        createdAt: now - 11 * MS_PER_DAY,
        updatedAt: now - 11 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_civ_1',
        tipo: 'materia',
        materia: 'civil',
        caratula: 'Sucesión Martínez, Jorge Luis',
        accion: 'Acompañar informes de dominio e inhibiciones para pedir declaratoria',
        estado: 'pendiente',
        completada: false,
        createdAt: now - 17 * MS_PER_DAY,
        updatedAt: now - 17 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_fam_1',
        tipo: 'materia',
        materia: 'familia',
        caratula: 'Ríos c/ Salgado s/ Alimentos',
        accion: 'Firmar convenio regulador y subir escrito de homologación',
        estado: 'a_terminar',
        completada: false,
        createdAt: now - 3 * MS_PER_DAY,
        updatedAt: now - 1 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_pen_1',
        tipo: 'materia',
        materia: 'penal',
        caratula: 'Legajo 4821/26 - Defensa Morales',
        accion: 'Pedir copias digitales de la pericia accidentológica en Fiscalía',
        estado: 'pendiente',
        completada: false,
        createdAt: now - 4 * MS_PER_DAY,
        updatedAt: now - 4 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_prev_1',
        tipo: 'materia',
        materia: 'art',
        caratula: 'Sosa, Alberto c/ Prevención ART S.A.',
        accion: 'Impugnar dictamen de Comisión Médica y ofrecer perito médico legista',
        estado: 'a_terminar',
        completada: false,
        createdAt: now - 5 * MS_PER_DAY,
        updatedAt: now - 2 * MS_PER_DAY,
        completedAt: null
      },
      {
        id: 'demo_hist_1',
        tipo: 'materia',
        materia: 'civil',
        caratula: 'Consorcio Av. Libertador 1420 c/ López',
        accion: 'Librar cédula de notificación de sentencia de trance y remate',
        estado: 'a_terminar',
        completada: true,
        createdAt: now - 9 * MS_PER_DAY,
        updatedAt: now - 2 * MS_PER_DAY,
        completedAt: now - 2 * MS_PER_DAY
      }
    ];
  }

  function loadLocalTasks() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) {
        const seed = createSeedTasks();
        saveLocalTasks(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeTask).filter(Boolean);
    } catch (err) {
      console.error('Error leyendo localStorage:', err);
      return [];
    }
  }

  function saveLocalTasks(tasks) {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(tasks));
    } catch (err) {
      console.error('Error guardando en localStorage:', err);
      showToast('No se pudo guardar localmente en el navegador.', 'error');
    }
  }

  function loadLocalAudiencias() {
    try {
      const raw = localStorage.getItem(LOCAL_AUDIENCIAS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeAudiencia).filter(Boolean);
    } catch (err) {
      console.error('Error leyendo audiencias locales:', err);
      return [];
    }
  }

  function saveLocalAudiencias(audiencias) {
    try {
      localStorage.setItem(LOCAL_AUDIENCIAS_KEY, JSON.stringify(audiencias));
    } catch (err) {
      console.error('Error guardando audiencias locales:', err);
      showToast('No se pudieron guardar las audiencias localmente.', 'error');
    }
  }

  function loadLocalDeudas() {
    try {
      const raw = localStorage.getItem(LOCAL_DEUDAS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeDeuda).filter(Boolean);
    } catch (err) {
      console.error('Error leyendo deudas locales:', err);
      return [];
    }
  }

  function saveLocalDeudas(deudas) {
    try {
      localStorage.setItem(LOCAL_DEUDAS_KEY, JSON.stringify(deudas));
    } catch (err) {
      console.error('Error guardando deudas locales:', err);
      showToast('No se pudieron guardar los planes de deuda localmente.', 'error');
    }
  }

  function initStorage() {
    const config = window.FIREBASE_CONFIG;
    const configReady = hasValidFirebaseConfig(config);
    const sdkReady = typeof window.firebase !== 'undefined' && typeof window.firebase.firestore === 'function';

    if (!configReady) {
      state.mode = 'local';
      state.tasks = loadLocalTasks();
      state.audiencias = loadLocalAudiencias();
      state.deudas = loadLocalDeudas();
      state.audienciasLoaded = true;
      setCloudStatus(
        'local',
        'Modo local · Configurar Firestore',
        'Aún no se ingresaron credenciales reales en firebase-config.js. Estás trabajando en modo local (guardado en este navegador) con datos iniciales de ejemplo.'
      );
      renderAll();
      maybeSendDailyNotification();
      return;
    }

    if (!sdkReady) {
      state.mode = 'local';
      state.tasks = loadLocalTasks();
      state.audiencias = loadLocalAudiencias();
      state.deudas = loadLocalDeudas();
      state.audienciasLoaded = true;
      setCloudStatus(
        'offline',
        'Sin SDK de Firebase · Modo local',
        'No se pudo cargar el SDK de Firebase desde internet. Revisá tu conexión y recargá la página.'
      );
      showAlertBanner(
        'Sin conexión con los servidores de Firebase',
        'Se activó el respaldo local temporal para que puedas seguir viendo tus datos.',
        false
      );
      renderAll();
      maybeSendDailyNotification();
      return;
    }

    try {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(config);
      }
      const db = window.firebase.firestore();
      state.db = db;
      state.mode = 'firestore';

      // Intentamos habilitar persistencia offline de Firestore de forma segura
      db.enablePersistence({ synchronizeTabs: true }).catch(() => {
        // Puede fallar en ventanas privadas o file://; no impide la sincronización normal
      });

      setCloudStatus(
        'offline',
        'Conectando a Firestore...',
        `Conectando con el proyecto "${config.projectId}" (colecciones "${COLLECTION_NAME}", "${AUDIENCIAS_COLLECTION}" y "${DEUDAS_COLLECTION}").`
      );

      state.unsubscribe = db.collection(COLLECTION_NAME).onSnapshot(
        { includeMetadataChanges: true },
        (snapshot) => {
          const loaded = [];
          snapshot.forEach((doc) => {
            const normalized = sanitizeTask({ id: doc.id, ...doc.data() });
            if (normalized) loaded.push(normalized);
          });

          state.tasks = loaded;

          if (snapshot.metadata.fromCache && !navigator.onLine) {
            setCloudStatus(
              'offline',
              'Sin conexión · Caché Firestore',
              'Estás sin internet. Los cambios se guardarán en caché y se sincronizarán automáticamente al reconectar.'
            );
          } else {
            if (!state.audienciasError && !state.deudasError) hideAlertBanner();
            setCloudStatus(
              'connected',
              'Firestore conectado',
              `Sincronización en tiempo real activa con el proyecto "${config.projectId}" (colecciones "${COLLECTION_NAME}", "${AUDIENCIAS_COLLECTION}" y "${DEUDAS_COLLECTION}").`
            );
          }

          renderAll();
        },
        (error) => {
          console.error('Error en suscripción Firestore (tareas):', error);
          const friendly = explainFirestoreError(error);
          setCloudStatus('error', 'Error de Firestore', `${friendly.title}: ${friendly.message}`);
          showAlertBanner(friendly.title, friendly.message, true);
        }
      );

      state.unsubscribeAudiencias = db.collection(AUDIENCIAS_COLLECTION).onSnapshot(
        { includeMetadataChanges: true },
        (snapshot) => {
          state.audienciasError = false;
          const loaded = [];
          snapshot.forEach((doc) => {
            const normalized = sanitizeAudiencia({ id: doc.id, ...doc.data() });
            if (normalized) loaded.push(normalized);
          });

          state.audiencias = loaded;
          state.audienciasLoaded = true;
          renderAll();
          maybeSendDailyNotification();
        },
        (error) => {
          state.audienciasError = true;
          console.error('Error en suscripción Firestore (audiencias):', error);
          const friendly = explainFirestoreError(error);
          showAlertBanner(
            `${friendly.title} (${AUDIENCIAS_COLLECTION})`,
            friendly.message,
            true
          );
        }
      );

      state.unsubscribeDeudas = db.collection(DEUDAS_COLLECTION).onSnapshot(
        { includeMetadataChanges: true },
        (snapshot) => {
          state.deudasError = false;
          const loaded = [];
          snapshot.forEach((doc) => {
            const normalized = sanitizeDeuda({ id: doc.id, ...doc.data() });
            if (normalized) loaded.push(normalized);
          });

          state.deudas = loaded;
          renderAll();
        },
        (error) => {
          state.deudasError = true;
          console.error('Error en suscripción Firestore (deudas):', error);
          const friendly = explainFirestoreError(error);
          showAlertBanner(
            `${friendly.title} (${DEUDAS_COLLECTION})`,
            friendly.message,
            true
          );
        }
      );
    } catch (error) {
      console.error('Error inicializando Firebase:', error);
      const friendly = explainFirestoreError(error);
      state.mode = 'local';
      state.tasks = loadLocalTasks();
      state.audiencias = loadLocalAudiencias();
      state.deudas = loadLocalDeudas();
      setCloudStatus('error', 'Error de configuración', friendly.message);
      showAlertBanner(friendly.title, friendly.message, true);
      renderAll();
    }
  }

  /* ==========================================================================
     OPERACIONES CRUD (FIRESTORE / LOCAL)
     ========================================================================== */

  async function persistTask(task) {
    const clean = sanitizeTask(task);
    if (!clean) return;

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(COLLECTION_NAME).doc(clean.id).set(clean, { merge: true });
      } catch (error) {
        console.error('Error guardando tarea en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.tasks.findIndex((t) => t.id === clean.id);
      if (idx >= 0) {
        state.tasks[idx] = clean;
      } else {
        state.tasks.unshift(clean);
      }
      saveLocalTasks(state.tasks);
      renderAll();
    }
  }

  async function updateTaskFields(taskId, patch) {
    const current = state.tasks.find((t) => t.id === taskId);
    if (!current) return;

    const updated = {
      ...current,
      ...patch,
      updatedAt: Date.now()
    };

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(COLLECTION_NAME).doc(taskId).set(updated, { merge: true });
      } catch (error) {
        console.error('Error actualizando tarea en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.tasks.findIndex((t) => t.id === taskId);
      if (idx >= 0) {
        state.tasks[idx] = updated;
        saveLocalTasks(state.tasks);
        renderAll();
      }
    }
  }

  async function deleteTaskPermanently(taskId) {
    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(COLLECTION_NAME).doc(taskId).delete();
      } catch (error) {
        console.error('Error eliminando tarea en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      state.tasks = state.tasks.filter((t) => t.id !== taskId);
      saveLocalTasks(state.tasks);
      renderAll();
    }
  }

  async function importTasksBulk(importedTasks) {
    if (importedTasks.length === 0) return;
    if (state.mode === 'firestore' && state.db) {
      const CHUNK_SIZE = 400; // Límite de Firestore batch es 500 operaciones
      for (let i = 0; i < importedTasks.length; i += CHUNK_SIZE) {
        const chunk = importedTasks.slice(i, i + CHUNK_SIZE);
        const batch = state.db.batch();
        chunk.forEach((task) => {
          const ref = state.db.collection(COLLECTION_NAME).doc(task.id);
          batch.set(ref, task, { merge: true });
        });
        await batch.commit();
      }
    } else {
      const map = new Map(state.tasks.map((t) => [t.id, t]));
      importedTasks.forEach((task) => map.set(task.id, task));
      state.tasks = Array.from(map.values());
      saveLocalTasks(state.tasks);
      renderAll();
    }
  }

  /* ==========================================================================
     OPERACIONES CRUD DE AUDIENCIAS (FIRESTORE / LOCAL)
     ========================================================================== */

  async function persistAudiencia(aud) {
    const clean = sanitizeAudiencia(aud);
    if (!clean) return;

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(AUDIENCIAS_COLLECTION).doc(clean.id).set(clean, { merge: true });
      } catch (error) {
        console.error('Error guardando audiencia en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.audiencias.findIndex((a) => a.id === clean.id);
      if (idx >= 0) {
        state.audiencias[idx] = clean;
      } else {
        state.audiencias.push(clean);
      }
      saveLocalAudiencias(state.audiencias);
      renderAll();
    }
  }

  async function updateAudienciaFields(audId, patch) {
    const current = state.audiencias.find((a) => a.id === audId);
    if (!current) return;

    const updated = {
      ...current,
      ...patch,
      updatedAt: Date.now()
    };

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(AUDIENCIAS_COLLECTION).doc(audId).set(updated, { merge: true });
      } catch (error) {
        console.error('Error actualizando audiencia en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.audiencias.findIndex((a) => a.id === audId);
      if (idx >= 0) {
        state.audiencias[idx] = updated;
        saveLocalAudiencias(state.audiencias);
        renderAll();
      }
    }
  }

  async function deleteAudienciaPermanently(audId) {
    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(AUDIENCIAS_COLLECTION).doc(audId).delete();
      } catch (error) {
        console.error('Error eliminando audiencia en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      state.audiencias = state.audiencias.filter((a) => a.id !== audId);
      saveLocalAudiencias(state.audiencias);
      renderAll();
    }
  }

  async function importAudienciasBulk(importedAudiencias) {
    if (importedAudiencias.length === 0) return;
    if (state.mode === 'firestore' && state.db) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < importedAudiencias.length; i += CHUNK_SIZE) {
        const chunk = importedAudiencias.slice(i, i + CHUNK_SIZE);
        const batch = state.db.batch();
        chunk.forEach((aud) => {
          const ref = state.db.collection(AUDIENCIAS_COLLECTION).doc(aud.id);
          batch.set(ref, aud, { merge: true });
        });
        await batch.commit();
      }
    } else {
      const map = new Map(state.audiencias.map((a) => [a.id, a]));
      importedAudiencias.forEach((aud) => map.set(aud.id, aud));
      state.audiencias = Array.from(map.values());
      saveLocalAudiencias(state.audiencias);
      renderAll();
    }
  }

  async function toggleAudienciaRealizada(audId, markDone) {
    const aud = state.audiencias.find((a) => a.id === audId);
    if (!aud) return;
    const isVenc = aud.tipo === 'vencimiento';

    try {
      await updateAudienciaFields(audId, {
        realizada: markDone,
        completedAt: markDone ? Date.now() : null
      });
      if (isVenc) {
        showToast(
          markDone ? 'Vencimiento marcado como realizado.' : 'Vencimiento restaurado a próximos.',
          'success'
        );
      } else {
        showToast(
          markDone ? 'Audiencia marcada como realizada.' : 'Audiencia restaurada a próximas.',
          'success'
        );
      }
    } catch (_) {
      // Ya notificado
    }
  }

  async function handleDeleteAudiencia(audId) {
    const aud = state.audiencias.find((a) => a.id === audId);
    if (!aud) return;
    const isVenc = aud.tipo === 'vencimiento';
    const labelTipo = isVenc ? 'el vencimiento' : 'la audiencia';
    const whenText = isVenc
      ? formatAudienciaDateShort(aud.fecha)
      : `${formatAudienciaDateShort(aud.fecha)} · ${aud.hora} hs`;

    const confirmed = window.confirm(
      `¿Eliminar ${labelTipo} "${aud.caratula}" (${whenText})?\n\nEsta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      await deleteAudienciaPermanently(audId);
      showToast(isVenc ? 'Vencimiento eliminado.' : 'Audiencia eliminada.', 'warning');
    } catch (_) {
      // Ya notificado
    }
  }

  /* ==========================================================================
     ACCIONES DE NEGOCIO
     ========================================================================== */

  async function addUrgentTask(text) {
    const clean = text.trim();
    if (!clean) return;

    const now = Date.now();
    const task = {
      id: generateId(),
      tipo: 'urgente',
      materia: null,
      caratula: clean,
      accion: '',
      estado: 'pendiente',
      completada: false,
      createdAt: now,
      updatedAt: now,
      completedAt: null
    };

    try {
      await persistTask(task);
      dom.urgentInput.value = '';
      showToast('Urgencia agregada.', 'success');
    } catch (_) {
      // Ya notificado
    }
  }

  async function moveUrgentToMateria(taskId, targetMateria) {
    if (!MATERIA_IDS.has(targetMateria)) return;
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    // Si la urgencia tiene separador " - " o ": ", lo dividimos en Carátula y Acción automáticamente
    let caratula = task.caratula;
    let accion = task.accion || '';

    if (!accion) {
      const dashIdx = caratula.indexOf(' - ');
      const colonIdx = caratula.indexOf(': ');
      if (dashIdx > 0 && (colonIdx === -1 || dashIdx < colonIdx)) {
        accion = caratula.slice(dashIdx + 3).trim();
        caratula = caratula.slice(0, dashIdx).trim();
      } else if (colonIdx > 0) {
        accion = caratula.slice(colonIdx + 2).trim();
        caratula = caratula.slice(0, colonIdx).trim();
      }
    }

    try {
      await updateTaskFields(taskId, {
        tipo: 'materia',
        materia: targetMateria,
        caratula,
        accion,
        estado: 'pendiente'
      });
      showToast(`Movida a ${MATERIA_MAP[targetMateria]}.`, 'success');
    } catch (_) {
      // Ya notificado
    }
  }

  async function toggleTaskEstado(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    const nextEstado = task.estado === 'pendiente' ? 'a_terminar' : 'pendiente';
    try {
      await updateTaskFields(taskId, { estado: nextEstado });
      const label = nextEstado === 'a_terminar' ? 'A terminar' : 'Pendiente';
      showToast(`Estado cambiado a "${label}".`, 'info');
    } catch (_) {
      // Ya notificado
    }
  }

  async function markTaskDone(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    try {
      await updateTaskFields(taskId, {
        completada: true,
        completedAt: Date.now()
      });
      showToast('Tarea marcada como hecha y enviada al Historial.', 'success');
    } catch (_) {
      // Ya notificado
    }
  }

  async function restoreTaskFromHistory(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    try {
      await updateTaskFields(taskId, {
        completada: false,
        completedAt: null
      });
      const dest = task.tipo === 'urgente'
        ? 'Urgente'
        : (MATERIA_MAP[task.materia] || 'su materia');
      showToast(`Tarea restaurada en ${dest}.`, 'success');
    } catch (_) {
      // Ya notificado
    }
  }

  async function handlePermanentDelete(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    const confirmed = window.confirm(
      `¿Eliminar definitivamente "${task.caratula}"?\n\nEsta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      await deleteTaskPermanently(taskId);
      showToast('Tarea eliminada definitivamente.', 'warning');
    } catch (_) {
      // Ya notificado
    }
  }

  /* ==========================================================================
     OPERACIONES CRUD DE DEUDAS (FIRESTORE / LOCAL)
     ========================================================================== */

  async function persistDeuda(plan) {
    const clean = sanitizeDeuda(plan);
    if (!clean) return;

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(DEUDAS_COLLECTION).doc(clean.id).set(clean, { merge: true });
      } catch (error) {
        console.error('Error guardando plan de deuda en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(`${friendly.title} (${DEUDAS_COLLECTION})`, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.deudas.findIndex((d) => d.id === clean.id);
      if (idx >= 0) {
        state.deudas[idx] = clean;
      } else {
        state.deudas.unshift(clean);
      }
      saveLocalDeudas(state.deudas);
      renderAll();
    }
  }

  async function updateDeudaFields(deudaId, patch) {
    const current = state.deudas.find((d) => d.id === deudaId);
    if (!current) return;

    const updated = sanitizeDeuda({
      ...current,
      ...patch,
      updatedAt: Date.now()
    });
    if (!updated) return;

    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(DEUDAS_COLLECTION).doc(deudaId).set(updated, { merge: true });
      } catch (error) {
        console.error('Error actualizando plan de deuda en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(`${friendly.title} (${DEUDAS_COLLECTION})`, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      const idx = state.deudas.findIndex((d) => d.id === deudaId);
      if (idx >= 0) {
        state.deudas[idx] = updated;
        saveLocalDeudas(state.deudas);
        renderAll();
      }
    }
  }

  async function deleteDeudaPermanently(deudaId) {
    if (state.mode === 'firestore' && state.db) {
      try {
        await state.db.collection(DEUDAS_COLLECTION).doc(deudaId).delete();
      } catch (error) {
        console.error('Error eliminando plan de deuda en Firestore:', error);
        const friendly = explainFirestoreError(error);
        showAlertBanner(`${friendly.title} (${DEUDAS_COLLECTION})`, friendly.message, true);
        showToast(friendly.title, 'error');
        throw error;
      }
    } else {
      state.deudas = state.deudas.filter((d) => d.id !== deudaId);
      saveLocalDeudas(state.deudas);
      renderAll();
    }
  }

  async function importDeudasBulk(importedDeudas) {
    if (importedDeudas.length === 0) return;
    if (state.mode === 'firestore' && state.db) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < importedDeudas.length; i += CHUNK_SIZE) {
        const chunk = importedDeudas.slice(i, i + CHUNK_SIZE);
        const batch = state.db.batch();
        chunk.forEach((plan) => {
          const ref = state.db.collection(DEUDAS_COLLECTION).doc(plan.id);
          batch.set(ref, plan, { merge: true });
        });
        await batch.commit();
      }
    } else {
      const map = new Map(state.deudas.map((d) => [d.id, d]));
      importedDeudas.forEach((plan) => map.set(plan.id, plan));
      state.deudas = Array.from(map.values());
      saveLocalDeudas(state.deudas);
      renderAll();
    }
  }

  /* ==========================================================================
     RESPALDO JSON (EXPORTAR / IMPORTAR)
     ========================================================================== */

  function exportBackupJson() {
    const now = new Date();
    const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}-${pad2(now.getMinutes())}`;
    const filename = `respaldo-estudio-juridico-${stamp}.json`;

    const audCount = state.audiencias.filter((a) => a.tipo !== 'vencimiento').length;
    const vencCount = state.audiencias.filter((a) => a.tipo === 'vencimiento').length;

    const payload = {
      app: 'gestor-tareas-estudio-juridico',
      version: 4,
      exportedAt: now.toISOString(),
      totalTareas: state.tasks.length,
      totalAudiencias: audCount,
      totalVencimientos: vencCount,
      totalDeudas: state.deudas.length,
      tareas: state.tasks,
      audiencias: state.audiencias,
      deudas: state.deudas
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    showToast(
      `Respaldo exportado (${state.tasks.length} tareas, ${audCount} audiencias, ${vencCount} vencimientos y ${state.deudas.length} planes de deuda).`,
      'success'
    );
  }

  async function handleImportJsonFile(file) {
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawTasks = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.tareas) ? parsed.tareas : null);
      const rawAudiencias = (!Array.isArray(parsed) && parsed && Array.isArray(parsed.audiencias))
        ? parsed.audiencias
        : null;
      const rawDeudas = (!Array.isArray(parsed) && parsed && Array.isArray(parsed.deudas))
        ? parsed.deudas
        : null;

      if (!rawTasks && !rawAudiencias && !rawDeudas) {
        showToast('El archivo JSON no tiene un formato de respaldo válido.', 'error');
        return;
      }

      const validTasks = rawTasks ? rawTasks.map(sanitizeTask).filter(Boolean) : [];
      const validAudiencias = rawAudiencias ? rawAudiencias.map(sanitizeAudiencia).filter(Boolean) : [];
      const validDeudas = rawDeudas ? rawDeudas.map(sanitizeDeuda).filter(Boolean) : [];

      if (validTasks.length === 0 && validAudiencias.length === 0 && validDeudas.length === 0) {
        showToast('El archivo seleccionado no contiene registros válidos para importar.', 'warning');
        return;
      }

      if (validTasks.length > 0) await importTasksBulk(validTasks);
      if (validAudiencias.length > 0) await importAudienciasBulk(validAudiencias);
      if (validDeudas.length > 0) await importDeudasBulk(validDeudas);

      const destino = state.mode === 'firestore' ? 'Firestore' : 'el almacenamiento local';
      const audOnly = validAudiencias.filter((a) => a.tipo !== 'vencimiento').length;
      const vencOnly = validAudiencias.filter((a) => a.tipo === 'vencimiento').length;
      const parts = [];
      if (validTasks.length > 0) parts.push(`${validTasks.length} ${validTasks.length === 1 ? 'tarea' : 'tareas'}`);
      if (audOnly > 0) parts.push(`${audOnly} ${audOnly === 1 ? 'audiencia' : 'audiencias'}`);
      if (vencOnly > 0) parts.push(`${vencOnly} ${vencOnly === 1 ? 'vencimiento' : 'vencimientos'}`);
      if (validDeudas.length > 0) parts.push(`${validDeudas.length} ${validDeudas.length === 1 ? 'plan de deuda' : 'planes de deuda'}`);
      showToast(`Se importaron ${parts.join(', ')} en ${destino}.`, 'success');
      closeModal('backupModal');
    } catch (error) {
      console.error('Error importando respaldo JSON:', error);
      if (error instanceof SyntaxError) {
        showToast('El archivo seleccionado no es un JSON válido.', 'error');
      } else {
        const friendly = explainFirestoreError(error);
        showAlertBanner(friendly.title, friendly.message, true);
        showToast(friendly.title, 'error');
      }
    } finally {
      dom.importJsonInput.value = '';
    }
  }

  /* ==========================================================================
     FILTRADO Y RENDERIZADO
     ========================================================================== */

  function matchesSearch(task, query) {
    const q = normalizeText(query);
    if (!q) return true;
    const materiaNombre = task.materia ? (MATERIA_MAP[task.materia] || '') : 'urgente radar';
    const haystack = normalizeText(`${task.caratula} ${task.accion} ${materiaNombre}`);
    return haystack.includes(q);
  }

  function matchesAudienciaSearch(aud, query) {
    const q = normalizeText(query);
    if (!q) return true;
    const isVenc = aud.tipo === 'vencimiento';
    const typeLabel = isVenc ? 'vencimiento plazo oficio' : 'audiencia';
    const modLabel = isVenc ? '' : (aud.modalidad === 'virtual' ? 'virtual zoom' : 'presencial');
    const desc = isVenc ? aud.detalle : aud.tipoOrganismo;
    const haystack = normalizeText(`${aud.caratula} ${desc} ${aud.enlaceSala} ${typeLabel} ${modLabel} ${aud.fecha} ${aud.hora}`);
    return haystack.includes(q);
  }

  function matchesDeudaSearch(plan, query) {
    const q = normalizeText(query);
    if (!q) return true;
    const cuotasText = (plan.cuotas || []).map((c) => `${c.medioPago} ${c.nota} ${c.numeroRecibo}`).join(' ');
    const haystack = normalizeText(`${plan.cliente} ${plan.concepto} ${plan.periodicidad} ${cuotasText}`);
    return haystack.includes(q);
  }

  /* ==========================================================================
     MENÚ LATERAL, VISTAS Y NOTIFICACIONES DEL NAVEGADOR
     ========================================================================== */

  function applySidebarState() {
    dom.appLayout.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  }

  function closeMobileSidebar() {
    dom.appLayout.classList.remove('sidebar-mobile-open');
    dom.sidebarBackdrop.classList.add('hidden');
  }

  function openMobileSidebar() {
    dom.appLayout.classList.add('sidebar-mobile-open');
    dom.sidebarBackdrop.classList.remove('hidden');
  }

  function setActiveView(view) {
    const validViews = ['tareas', 'audiencias', 'deudas'];
    state.activeView = validViews.includes(view) ? view : 'tareas';

    const isTareas = state.activeView === 'tareas';
    const isAud = state.activeView === 'audiencias';
    const isDeudas = state.activeView === 'deudas';

    dom.tasksView.classList.toggle('hidden', !isTareas);
    dom.audienciasView.classList.toggle('hidden', !isAud);
    dom.deudasView.classList.toggle('hidden', !isDeudas);

    document.querySelectorAll('[data-nav-view]').forEach((btn) => {
      const active = btn.dataset.navView === state.activeView;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    const headerTitles = {
      tareas: 'Gestor de Tareas',
      audiencias: 'Audiencias y Vencimientos',
      deudas: 'Deudas'
    };
    dom.headerViewTitle.textContent = headerTitles[state.activeView];

    dom.searchInput.placeholder = isAud
      ? 'Buscar audiencia o vencimiento...'
      : (isDeudas ? 'Buscar plan por cliente o concepto...' : 'Buscar cliente, expediente o acción...');

    closeMobileSidebar();
    renderAll();
  }

  function updateNotificationButtonUI() {
    if (!('Notification' in window)) {
      dom.enableNotifBtn.classList.add('hidden');
      return;
    }

    const perm = Notification.permission;
    dom.enableNotifBtn.classList.remove('is-granted', 'is-denied');

    if (perm === 'granted') {
      dom.enableNotifBtn.classList.add('is-granted');
      dom.enableNotifLabel.textContent = 'Avisos activos';
      dom.enableNotifBtn.title = 'Notificaciones activas: se avisa 1 vez al día si hay audiencias o vencimientos hoy o mañana.';
    } else if (perm === 'denied') {
      dom.enableNotifBtn.classList.add('is-denied');
      dom.enableNotifLabel.textContent = 'Avisos bloqueados';
      dom.enableNotifBtn.title = 'Permiso bloqueado en el navegador. Habilitalo desde el ícono de candado/ajustes de la barra de direcciones.';
    } else {
      dom.enableNotifLabel.textContent = 'Activar avisos';
      dom.enableNotifBtn.title = 'Activar notificaciones del navegador para audiencias y vencimientos de hoy o mañana.';
    }
  }

  async function handleEnableNotificationsClick() {
    if (!('Notification' in window)) {
      showToast('Este navegador no soporta notificaciones de escritorio.', 'warning');
      return;
    }

    if (Notification.permission === 'granted') {
      showToast('Los avisos diarios ya están activados en este navegador.', 'info');
      maybeSendDailyNotification();
      return;
    }

    if (Notification.permission === 'denied') {
      showToast('Los avisos están bloqueados en este navegador. Habilitalos desde la configuración del sitio.', 'warning');
      return;
    }

    try {
      const result = await Notification.requestPermission();
      updateNotificationButtonUI();
      if (result === 'granted') {
        showToast('Avisos activados. Recibirás una notificación diaria si tenés audiencias o vencimientos hoy o mañana.', 'success');
        maybeSendDailyNotification();
      } else {
        showToast('No se otorgó permiso para notificaciones.', 'info');
      }
    } catch (err) {
      console.error('Error solicitando permiso de notificaciones:', err);
      showToast('No se pudo solicitar permiso de notificaciones.', 'error');
    }
  }

  function maybeSendDailyNotification() {
    if (!state.audienciasLoaded) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    const todayStr = getLocalDateStr();
    try {
      if (localStorage.getItem(LAST_NOTIF_DATE_KEY) === todayStr) return;
    } catch (_) {
      // Continuamos si localStorage no está disponible
    }

    const { todayItems, tomorrowItems } = getTodayAndTomorrowAgenda();
    if (todayItems.length === 0 && tomorrowItems.length === 0) return;

    const lines = [];
    if (todayItems.length > 0) {
      lines.push(`HOY: ${formatEventMixSummary(todayItems)}`);
    }
    if (tomorrowItems.length > 0) {
      lines.push(`MAÑANA: ${formatEventMixSummary(tomorrowItems)}`);
    }

    const preview = [...todayItems, ...tomorrowItems]
      .slice(0, 2)
      .map((i) => `• ${i.caratula}`)
      .join('\n');

    try {
      const notif = new Notification('Agenda próxima - Estudio Jurídico', {
        body: `${lines.join(' · ')}\n${preview}`,
        tag: `agenda-${todayStr}`
      });

      notif.onclick = () => {
        window.focus();
        setActiveView('audiencias');
        notif.close();
      };

      try {
        localStorage.setItem(LAST_NOTIF_DATE_KEY, todayStr);
      } catch (_) {
        // Ignorar
      }
    } catch (err) {
      console.error('No se pudo mostrar la notificación:', err);
    }
  }

  function renderTodayAgendaBanner() {
    const { todayItems, tomorrowItems } = getTodayAndTomorrowAgenda();
    const total = todayItems.length + tomorrowItems.length;

    if (total === 0) {
      dom.todayAgendaBanner.classList.add('hidden');
      return;
    }

    const segments = [];
    if (todayItems.length > 0) {
      segments.push(`HOY: ${formatEventMixSummary(todayItems)}`);
    }
    if (tomorrowItems.length > 0) {
      segments.push(`MAÑANA: ${formatEventMixSummary(tomorrowItems)}`);
    }

    dom.todayAgendaTitle.textContent = todayItems.length > 0
      ? 'Atención — Agenda de hoy y mañana:'
      : 'Recordatorio para mañana:';
    dom.todayAgendaMessage.textContent = segments.join('  ·  ');
    dom.todayAgendaBanner.classList.remove('hidden');
  }

  function renderAll() {
    renderHeaderMeta();
    renderTodayAgendaBanner();
    if (state.activeView === 'audiencias') {
      renderAudienciasSection();
    } else if (state.activeView === 'deudas') {
      renderDeudasSection();
    } else if (state.activeView === 'tareas') {
      renderRadar();
      renderMateriasTabs();
      renderMateriaPanel();
    }
    renderBackupStats();
    if (!dom.historyModal.classList.contains('hidden')) {
      renderHistoryList();
    }
  }

  function renderHeaderMeta() {
    const completedCount = state.tasks.filter((t) => t.completada).length;
    dom.historyCountBadge.textContent = String(completedCount);

    const upcoming7 = getUpcoming7DaysCount();
    dom.audienciasWeekBadge.textContent = String(upcoming7);
    dom.audienciasWeekBadge.classList.toggle('has-upcoming', upcoming7 > 0);
    dom.audienciasTopSummary.textContent = `${upcoming7} ${upcoming7 === 1 ? 'evento' : 'eventos'} en los próximos 7 días`;

    const activeDeudasCount = state.deudas.filter((d) => !computeDeudaMetrics(d).completado).length;
    dom.deudasActiveBadge.textContent = String(activeDeudasCount);
    dom.deudasActiveBadge.classList.toggle('has-upcoming', activeDeudasCount > 0);

    const hasQuery = state.searchQuery.trim().length > 0;
    dom.clearSearchBtn.classList.toggle('hidden', !hasQuery);

    if (hasQuery) {
      let activeMatches = 0;
      if (state.activeView === 'audiencias') {
        activeMatches = state.audiencias.filter((a) => matchesAudienciaSearch(a, state.searchQuery)).length;
      } else if (state.activeView === 'deudas') {
        activeMatches = state.deudas.filter((d) => matchesDeudaSearch(d, state.searchQuery)).length;
      } else {
        activeMatches = state.tasks.filter((t) => !t.completada && matchesSearch(t, state.searchQuery)).length;
      }
      dom.searchCount.textContent = `${activeMatches} ${activeMatches === 1 ? 'resultado' : 'resultados'}`;
      dom.searchCount.classList.remove('hidden');
    } else {
      dom.searchCount.classList.add('hidden');
    }
  }

  function renderRadar() {
    const allUrgent = state.tasks
      .filter((t) => !t.completada && t.tipo === 'urgente')
      .sort((a, b) => b.createdAt - a.createdAt);

    const visibleUrgent = allUrgent.filter((t) => matchesSearch(t, state.searchQuery));

    dom.radarCountBadge.textContent = `${allUrgent.length} ${allUrgent.length === 1 ? 'activa' : 'activas'}`;

    if (visibleUrgent.length === 0) {
      const msg = state.searchQuery.trim()
        ? 'No hay urgencias que coincidan con la búsqueda.'
        : 'Sin urgencias activas.';
      dom.urgentList.innerHTML = `<div class="radar-empty">${escapeHtml(msg)}</div>`;
      return;
    }

    const optionsHtml = MATERIAS.map(
      (m) => `<option value="${m.id}">${escapeHtml(m.nombre)}</option>`
    ).join('');

    dom.urgentList.innerHTML = visibleUrgent
      .map((task) => {
        const age = formatAgeInfo(task.createdAt);
        const ageClass = age.level === 'alert' ? 'age-alert' : (age.level === 'warn' ? 'age-warn' : '');
        return `
          <article class="urgent-item" data-task-id="${escapeHtml(task.id)}">
            <div class="urgent-item-main">
              <div class="urgent-item-text">${highlightMatch(task.caratula, state.searchQuery)}</div>
              <div class="urgent-item-meta">
                <span class="age-badge ${ageClass}">${escapeHtml(age.label)}</span>
              </div>
            </div>
            <div class="urgent-item-controls">
              <select class="move-select" data-action="move-urgent" data-task-id="${escapeHtml(task.id)}" aria-label="Mover a materia">
                <option value="">Mover a materia...</option>
                ${optionsHtml}
              </select>
              <button type="button" class="icon-btn" data-action="edit-task" data-task-id="${escapeHtml(task.id)}" title="Editar urgencia" aria-label="Editar urgencia">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
              <button type="button" class="btn-urgent-done" data-action="done-task" data-task-id="${escapeHtml(task.id)}" title="Marcar como hecho">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>Hecho</span>
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function setActiveMateria(materiaId) {
    if (!MATERIA_IDS.has(materiaId)) return;
    state.activeMateria = materiaId;
    try {
      sessionStorage.setItem(ACTIVE_TAB_KEY, materiaId);
    } catch (_) {
      // Ignorar si sessionStorage no está disponible
    }
    if (state.searchQuery.trim()) {
      state.searchQuery = '';
      dom.searchInput.value = '';
    }
    renderAll();
  }

  function renderMateriasTabs() {
    const activeMateriaTasks = state.tasks.filter((t) => !t.completada && t.tipo === 'materia');
    const isSearching = state.searchQuery.trim().length > 0;

    dom.materiasTabs.innerHTML = MATERIAS.map((materia) => {
      const colAll = activeMateriaTasks.filter((t) => t.materia === materia.id);
      const pendientesCount = colAll.filter((t) => t.estado === 'pendiente').length;
      const aTerminarCount = colAll.filter((t) => t.estado === 'a_terminar').length;
      const pendLabel = pendientesCount === 1 ? 'pendiente' : 'pendientes';

      const isActive = !isSearching && state.activeMateria === materia.id;
      const matchCount = isSearching
        ? colAll.filter((t) => matchesSearch(t, state.searchQuery)).length
        : 0;
      const dimClass = isSearching && matchCount === 0 ? 'is-search-dim' : '';

      const badgeHtml = isSearching
        ? `<span class="materia-tab-match" title="Coincidencias en ${escapeHtml(materia.nombre)}">${matchCount}</span>`
        : `<span class="materia-total" title="Total activas">${colAll.length}</span>`;

      return `
        <button
          type="button"
          class="materia-tab ${isActive ? 'is-active' : ''} ${dimClass}"
          role="tab"
          aria-selected="${isActive ? 'true' : 'false'}"
          data-action="select-materia"
          data-materia="${materia.id}"
        >
          <div class="materia-tab-top">
            <span class="materia-title">
              <span class="materia-dot" aria-hidden="true"></span>
              <span>${escapeHtml(materia.nombre)}</span>
            </span>
            ${badgeHtml}
          </div>
          <div class="materia-counters">
            <span class="counter-pendiente">${pendientesCount} ${pendLabel}</span>
            <span class="counter-sep">·</span>
            <span class="counter-terminar">${aTerminarCount} a terminar</span>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderMateriaPanel() {
    const activeMateriaTasks = state.tasks.filter((t) => !t.completada && t.tipo === 'materia');
    const query = state.searchQuery.trim();

    if (query) {
      // Búsqueda global: muestra coincidencias de cualquier materia
      const matches = activeMateriaTasks
        .filter((t) => matchesSearch(t, query))
        .sort(compareTasksByPriority);

      dom.materiaPanel.removeAttribute('data-materia');

      const cardsHtml = matches.length > 0
        ? matches.map((task) => renderTaskCard(task, true)).join('')
        : `<div class="column-empty">No se encontraron tareas en ninguna materia para «${escapeHtml(query)}».</div>`;

      dom.materiaPanel.innerHTML = `
        <div class="materia-accent-bar"></div>
        <header class="materia-panel-header">
          <div class="materia-panel-heading">
            <h2 class="materia-panel-title">
              <span>Resultados en todas las materias</span>
            </h2>
            <div class="materia-counters materia-panel-counters">
              <span>${matches.length} ${matches.length === 1 ? 'coincidencia' : 'coincidencias'} para «${escapeHtml(query)}»</span>
            </div>
          </div>
          <button type="button" class="btn btn-secondary" data-action="clear-search">
            Volver a ${escapeHtml(MATERIA_MAP[state.activeMateria])}
          </button>
        </header>
        <div class="materia-tasks-grid">
          ${cardsHtml}
        </div>
      `;
      return;
    }

    // Vista enfocada: muestra solo las tareas de la materia seleccionada
    const materiaId = state.activeMateria;
    const materiaNombre = MATERIA_MAP[materiaId] || 'Materia';
    const colAll = activeMateriaTasks
      .filter((t) => t.materia === materiaId)
      .sort(compareTasksByPriority);

    const pendientesCount = colAll.filter((t) => t.estado === 'pendiente').length;
    const aTerminarCount = colAll.filter((t) => t.estado === 'a_terminar').length;
    const pendLabel = pendientesCount === 1 ? 'pendiente' : 'pendientes';

    dom.materiaPanel.setAttribute('data-materia', materiaId);

    const cardsHtml = colAll.length > 0
      ? colAll.map((task) => renderTaskCard(task, false)).join('')
      : `
        <div class="column-empty">
          <span>No hay tareas activas en ${escapeHtml(materiaNombre)}.</span>
          <button type="button" class="btn btn-secondary" data-action="new-task" data-materia="${materiaId}">
            + Agregar la primera tarea
          </button>
        </div>
      `;

    dom.materiaPanel.innerHTML = `
      <div class="materia-accent-bar"></div>
      <header class="materia-panel-header">
        <div class="materia-panel-heading">
          <h2 class="materia-panel-title">
            <span class="materia-dot" aria-hidden="true"></span>
            <span>${escapeHtml(materiaNombre)}</span>
          </h2>
          <div class="materia-counters materia-panel-counters">
            <span class="counter-pendiente">${pendientesCount} ${pendLabel}</span>
            <span class="counter-sep">·</span>
            <span class="counter-terminar">${aTerminarCount} a terminar</span>
          </div>
        </div>
        <button type="button" class="btn-new-task" data-action="new-task" data-materia="${materiaId}">
          <span>+ Nueva Tarea</span>
        </button>
      </header>
      <div class="materia-tasks-grid">
        ${cardsHtml}
      </div>
    `;
  }

  function renderTaskCard(task, showMateriaBadge = false) {
    const isPendiente = task.estado === 'pendiente';
    const stateLabel = isPendiente ? 'Pendiente' : 'A terminar';
    const stateClass = isPendiente ? 'state-pendiente' : 'state-a_terminar';
    const nextStateLabel = isPendiente ? 'A terminar' : 'Pendiente';

    const prioridad = normalizePrioridad(task.prioridad);
    const prioLabel = PRIORIDAD_LABEL[prioridad] || 'Media';
    const prioCardClass = prioridad === 'alta' ? 'is-prio-alta' : '';

    const age = formatAgeInfo(task.createdAt);
    const staleCardClass = age.level === 'alert'
      ? 'is-very-stale'
      : (age.level === 'warn' ? 'is-stale' : '');
    const ageBadgeClass = age.level === 'alert'
      ? 'age-alert'
      : (age.level === 'warn' ? 'age-warn' : '');

    const accionHtml = task.accion
      ? `<p class="task-accion">${highlightMatch(task.accion, state.searchQuery)}</p>`
      : `<p class="task-accion task-accion-empty">Sin acción detallada (clic en editar para agregar)</p>`;

    const materiaBadgeHtml = showMateriaBadge && task.materia
      ? `<span class="materia-badge" data-materia="${escapeHtml(task.materia)}"><span class="materia-dot" aria-hidden="true"></span>${escapeHtml(MATERIA_MAP[task.materia] || task.materia)}</span>`
      : '';

    return `
      <article class="task-card ${staleCardClass} ${prioCardClass}" data-task-id="${escapeHtml(task.id)}">
        <div class="task-card-top">
          <div class="task-card-badges">
            <button
              type="button"
              class="state-toggle-btn ${stateClass}"
              data-action="toggle-state"
              data-task-id="${escapeHtml(task.id)}"
              title="Clic para cambiar a ${nextStateLabel}"
            >
              <span class="state-dot" aria-hidden="true"></span>
              <span>${stateLabel}</span>
              <svg class="swap-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M7 16V4m0 0L3 8m4-4 4 4" />
                <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
              </svg>
            </button>

            <span class="priority-badge prio-${prioridad}" title="Prioridad ${prioLabel}">
              <span class="prio-dot" aria-hidden="true"></span>
              <span>${prioLabel}</span>
            </span>
          </div>

          <div class="task-card-actions">
            ${materiaBadgeHtml}
            <button
              type="button"
              class="icon-btn"
              data-action="edit-task"
              data-task-id="${escapeHtml(task.id)}"
              title="Editar tarea"
              aria-label="Editar tarea"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
          </div>
        </div>

        <h3 class="task-caratula">${highlightMatch(task.caratula, state.searchQuery)}</h3>
        ${accionHtml}

        <div class="task-card-footer">
          <span class="age-badge ${ageBadgeClass}" title="Creada el ${escapeHtml(formatDateTime(task.createdAt))}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span>${escapeHtml(age.label)}</span>
          </span>

          <button
            type="button"
            class="btn-mark-done-inline"
            data-action="done-task"
            data-task-id="${escapeHtml(task.id)}"
            title="Marcar como hecha y mover al Historial"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>Hecho</span>
          </button>
        </div>
      </article>
    `;
  }

  function renderHistoryList() {
    const allCompleted = state.tasks
      .filter((t) => t.completada)
      .sort((a, b) => (b.completedAt || b.updatedAt) - (a.completedAt || a.updatedAt));

    const filtered = allCompleted.filter((task) => {
      if (state.historyFilter !== 'todas') {
        if (state.historyFilter === 'urgente' && task.tipo !== 'urgente') return false;
        if (state.historyFilter !== 'urgente' && task.materia !== state.historyFilter) return false;
      }
      return matchesSearch(task, state.historySearch);
    });

    dom.historySummary.textContent = `${filtered.length} de ${allCompleted.length} ${allCompleted.length === 1 ? 'tarea completada' : 'tareas completadas'}`;

    if (filtered.length === 0) {
      dom.historyList.innerHTML = `
        <div class="history-empty">
          ${allCompleted.length === 0
            ? 'Todavía no hay tareas completadas en el historial.'
            : 'No se encontraron tareas completadas con los filtros actuales.'}
        </div>
      `;
      return;
    }

    dom.historyList.innerHTML = filtered.map((task) => {
      const originLabel = task.tipo === 'urgente'
        ? 'Urgente'
        : (MATERIA_MAP[task.materia] || 'Materia');
      const originClass = task.tipo === 'urgente' ? 'origin-urgente' : '';

      return `
        <article class="history-item">
          <div class="history-item-info">
            <div class="history-badges">
              <span class="origin-pill ${originClass}">${escapeHtml(originLabel)}</span>
              <span class="history-dates">
                Finalizada el ${escapeHtml(formatDateTime(task.completedAt || task.updatedAt))} · Creada el ${escapeHtml(formatShortDate(task.createdAt))}
              </span>
            </div>
            <h4 class="history-title">${escapeHtml(task.caratula)}</h4>
            ${task.accion ? `<p class="history-desc">${escapeHtml(task.accion)}</p>` : ''}
          </div>
          <div class="history-actions">
            <button type="button" class="btn-restore" data-action="restore-task" data-task-id="${escapeHtml(task.id)}">
              Restaurar
            </button>
            <button type="button" class="btn-perm-delete" data-action="delete-task" data-task-id="${escapeHtml(task.id)}">
              Eliminar
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderBackupStats() {
    const active = state.tasks.filter((t) => !t.completada).length;
    const completed = state.tasks.length - active;
    const audTotal = state.audiencias.filter((a) => a.tipo !== 'vencimiento').length;
    const vencTotal = state.audiencias.filter((a) => a.tipo === 'vencimiento').length;
    dom.backupStatsText.textContent = `${state.tasks.length} tareas (${active} activas · ${completed} completadas) · ${audTotal} audiencias · ${vencTotal} vencimientos · ${state.deudas.length} planes de deuda`;
  }

  /* ==========================================================================
     RENDERIZADO DE DEUDAS (PLANES DE PAGO, CUOTAS Y RECIBOS IMPRIMIBLES)
     ========================================================================== */

  function getVisibleDeudas() {
    const filter = state.deudasFilter;
    const localQuery = state.deudasSearch.trim();
    const globalQuery = state.searchQuery.trim();
    const effectiveQuery = localQuery || globalQuery;

    const enriched = state.deudas.map((plan) => ({
      plan,
      metrics: computeDeudaMetrics(plan)
    }));

    let visible = enriched;
    if (filter === 'activos') visible = visible.filter((e) => !e.metrics.completado);
    else if (filter === 'completados') visible = visible.filter((e) => e.metrics.completado);

    if (effectiveQuery) {
      visible = visible.filter((e) => matchesDeudaSearch(e.plan, effectiveQuery));
    }

    visible.sort((a, b) => {
      if (a.metrics.completado !== b.metrics.completado) {
        return a.metrics.completado ? 1 : -1;
      }
      return b.plan.createdAt - a.plan.createdAt;
    });

    return { enriched, visible, effectiveQuery };
  }

  function renderDeudasSection() {
    const todayStr = getLocalDateStr();
    const filter = state.deudasFilter; // 'activos' | 'completados' | 'todos'

    document.querySelectorAll('[data-deuda-filter]').forEach((btn) => {
      const active = btn.dataset.deudaFilter === filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    dom.clearDeudasSearchBtn.classList.toggle('hidden', state.deudasSearch.trim().length === 0);

    const { enriched, visible, effectiveQuery } = getVisibleDeudas();

    const activosCount = enriched.filter((e) => !e.metrics.completado).length;
    const canceladosCount = enriched.length - activosCount;
    dom.deudasTopSummary.textContent = `${activosCount} ${activosCount === 1 ? 'activo' : 'activos'} · ${canceladosCount} ${canceladosCount === 1 ? 'cancelado' : 'cancelados'}`;

    // Resumen general secundario separado (solo visible si hay 2+ planes visibles para no confundirlo con los montos individuales)
    if (visible.length >= 2) {
      const sumTotal = visible.reduce((acc, e) => acc + e.metrics.total, 0);
      const sumCobrado = visible.reduce((acc, e) => acc + e.metrics.cobrado, 0);
      const sumSaldo = visible.reduce((acc, e) => acc + e.metrics.saldo, 0);
      dom.deudasGlobalLabel.textContent = `Resumen general (${visible.length} planes):`;
      dom.deudasKpiTotal.textContent = formatCurrency(sumTotal);
      dom.deudasKpiCobrado.textContent = formatCurrency(sumCobrado);
      dom.deudasKpiSaldo.textContent = formatCurrency(sumSaldo);
      dom.deudasGlobalSummaryBar.classList.remove('hidden');
    } else {
      dom.deudasGlobalSummaryBar.classList.add('hidden');
    }

    dom.expandAllDeudasBtn.disabled = visible.length === 0;
    dom.collapseAllDeudasBtn.disabled = state.expandedDeudas.size === 0;

    if (visible.length === 0) {
      let emptyMsg = 'No hay planes de pago cargados todavía.';
      if (effectiveQuery) emptyMsg = `No se encontraron planes de pago para «${effectiveQuery}».`;
      else if (filter === 'activos' && enriched.length > 0) emptyMsg = 'No hay planes activos pendientes de cobro.';
      else if (filter === 'completados') emptyMsg = 'Todavía no hay planes de pago cancelados.';

      dom.deudasList.innerHTML = `
        <div class="materia-panel">
          <div class="column-empty">
            <span>${escapeHtml(emptyMsg)}</span>
            ${filter !== 'completados'
              ? `<button type="button" class="btn btn-secondary" data-action="new-deuda">+ Crear primer plan de pagos</button>`
              : ''}
          </div>
        </div>
      `;
      return;
    }

    dom.deudasList.innerHTML = visible.map(({ plan, metrics }) => {
      const isExpanded = state.expandedDeudas.has(plan.id);
      const perLabel = PERIODICIDAD_LABEL[plan.periodicidad] || 'Mensual';
      const statusPill = metrics.completado
        ? `<span class="deuda-status-pill is-completado">Cancelado</span>`
        : `<span class="deuda-status-pill is-activo">Activo</span>`;

      const progressShort = metrics.parcialesCount > 0
        ? `${metrics.pagadasCount}/${metrics.totalCuotas} · ${metrics.parcialesCount} parcial`
        : `${metrics.pagadasCount}/${metrics.totalCuotas}`;

      const cuotasHtml = isExpanded ? plan.cuotas.map((cuota) => {
        const isPaid = cuota.pagada;
        const isPartial = !isPaid && cuota.montoPagado > 0;
        const isOverdue = !isPaid && diffCalendarDays(cuota.fechaVencimiento, todayStr) < 0;
        const remaining = Math.max(0, roundMoney(cuota.monto - cuota.montoPagado));

        const rowClasses = [
          'cuota-row',
          isPaid ? 'is-paid' : '',
          isPartial ? 'is-partial' : '',
          isOverdue && !isPartial ? 'is-overdue' : ''
        ].filter(Boolean).join(' ');

        const checkClass = isPaid
          ? 'is-checked'
          : (isPartial ? 'is-partial-check' : '');

        const checkIcon = isPaid
          ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>`
          : (isPartial
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="6" y1="12" x2="18" y2="12" /></svg>`
            : '');

        let statusPillHtml = `<span class="cuota-pill pill-pendiente">Pendiente</span>`;
        if (isPaid) statusPillHtml = `<span class="cuota-pill pill-pagada">Pagada</span>`;
        else if (isPartial) statusPillHtml = `<span class="cuota-pill pill-parcial">Pago parcial</span>`;

        const pagoMetaParts = [];
        if (cuota.fechaPago) pagoMetaParts.push(`Cobrado el ${formatDateSlash(cuota.fechaPago)}`);
        if (cuota.medioPago) pagoMetaParts.push(cuota.medioPago);
        if (cuota.nota) pagoMetaParts.push(cuota.nota);
        const pagoMetaHtml = pagoMetaParts.length > 0
          ? `<span>${escapeHtml(pagoMetaParts.join(' · '))}</span>`
          : '';

        const imputacionHtml = cuota.notaImputacion
          ? `<span class="cuota-imputacion-note">${escapeHtml(cuota.notaImputacion)}</span>`
          : '';

        const hasOverpay = cuota.montoRecibido > cuota.monto + 0.005;

        const reciboBtnHtml = (cuota.montoPagado > 0 || cuota.montoRecibido > 0)
          ? `
            <button type="button" class="btn-recibo" data-action="print-recibo" data-deuda-id="${escapeHtml(plan.id)}" data-cuota-num="${cuota.numero}" title="Generar recibo imprimible">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              <span>Recibo</span>
            </button>
          `
          : '';

        const cobrarBtnHtml = !isPaid
          ? `<button type="button" class="btn-cobrar-inline" data-action="open-pago" data-deuda-id="${escapeHtml(plan.id)}" data-cuota-num="${cuota.numero}">${isPartial ? 'Completar' : 'Cobrar'}</button>`
          : `<button type="button" class="btn-edit-pago-inline" data-action="edit-pago" data-deuda-id="${escapeHtml(plan.id)}" data-cuota-num="${cuota.numero}" title="Editar importe, fecha o medio de pago">Editar pago</button>`;

        return `
          <div class="${rowClasses}">
            <button
              type="button"
              class="cuota-check-btn ${checkClass}"
              data-action="toggle-cuota"
              data-deuda-id="${escapeHtml(plan.id)}"
              data-cuota-num="${cuota.numero}"
              title="${isPaid ? 'Desmarcar cuota como pagada' : 'Registrar pago de esta cuota'}"
              aria-label="${isPaid ? 'Cuota pagada' : 'Marcar cuota como pagada'}"
            >
              ${checkIcon}
            </button>

            <div class="cuota-num-col">
              <strong>Cuota ${cuota.numero}</strong>
              <span class="cuota-due ${isOverdue ? 'is-overdue-text' : ''}">
                Vto. ${escapeHtml(formatDateSlash(cuota.fechaVencimiento))}${isOverdue ? ' · Vencida' : ''}
              </span>
            </div>

            <div class="cuota-amount-col">
              <span class="cuota-amount-main">${escapeHtml(formatCurrency(cuota.monto))}</span>
              ${hasOverpay
                ? `<span class="cuota-overpaid-tag">Abonado: ${escapeHtml(formatCurrency(cuota.montoRecibido))}</span>`
                : (isPartial
                  ? `<span class="cuota-partial-detail">Abonado: ${escapeHtml(formatCurrency(cuota.montoPagado))} · Resta: ${escapeHtml(formatCurrency(remaining))}</span>`
                  : '')}
            </div>

            <div class="cuota-status-col">
              ${statusPillHtml}
              ${imputacionHtml}
              ${pagoMetaHtml}
            </div>

            <div class="cuota-actions-col">
              ${cobrarBtnHtml}
              ${reciboBtnHtml}
              <button
                type="button"
                class="icon-btn"
                data-action="edit-cuota"
                data-deuda-id="${escapeHtml(plan.id)}"
                data-cuota-num="${cuota.numero}"
                title="Editar monto o vencimiento de esta cuota"
                aria-label="Editar cuota"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
            </div>
          </div>
        `;
      }).join('') : '';

      return `
        <article class="deuda-card ${metrics.completado ? 'is-completed' : ''} ${isExpanded ? 'is-expanded' : ''}" data-deuda-id="${escapeHtml(plan.id)}">
          <button
            type="button"
            class="deuda-accordion-trigger"
            data-action="toggle-deuda-accordion"
            data-deuda-id="${escapeHtml(plan.id)}"
            aria-expanded="${isExpanded ? 'true' : 'false'}"
          >
            <div class="deuda-trigger-left">
              <span class="deuda-chevron" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
              <div class="deuda-title-wrap">
                <div class="deuda-title-row">
                  <h3>${highlightMatch(plan.cliente, effectiveQuery)}</h3>
                  <span class="deuda-concepto-pill">${highlightMatch(plan.concepto, effectiveQuery)}</span>
                  <span class="deuda-progress-pill" title="Cuotas saldadas">${escapeHtml(progressShort)} cuotas</span>
                  ${statusPill}
                </div>
              </div>
            </div>

            <div class="deuda-trigger-totals">
              <div class="deuda-metric">
                <span>Total deuda</span>
                <strong>${escapeHtml(formatCurrency(metrics.total))}</strong>
              </div>
              <div class="deuda-metric metric-cobrado">
                <span>Cobrado</span>
                <strong>${escapeHtml(formatCurrency(metrics.cobrado))}</strong>
              </div>
              <div class="deuda-metric metric-saldo ${metrics.saldo <= 0.005 ? 'is-zero' : ''}">
                <span>Saldo pendiente</span>
                <strong>${escapeHtml(formatCurrency(metrics.saldo))}</strong>
              </div>
            </div>
          </button>

          ${isExpanded ? `
            <div class="deuda-accordion-body">
              <div class="deuda-expanded-bar">
                <div class="deuda-expanded-left">
                  <span class="deuda-meta-sub">
                    Periodicidad: <strong>${escapeHtml(perLabel)}</strong> · Primer vencimiento: <strong>${escapeHtml(formatDateSlash(plan.fechaInicio))}</strong>
                  </span>
                  <div class="deuda-progress-col">
                    <div class="deuda-progress-labels">
                      <span>Progreso: <strong>${escapeHtml(progressShort)} cuotas</strong></span>
                      <span>${metrics.progresoPct}%</span>
                    </div>
                    <div class="deuda-progress-track">
                      <div class="deuda-progress-fill" style="width: ${metrics.progresoPct}%;"></div>
                    </div>
                  </div>
                </div>

                <div class="deuda-card-actions">
                  <button type="button" class="btn btn-secondary btn-xs" data-action="print-resumen" data-deuda-id="${escapeHtml(plan.id)}">
                    Resumen / Estado de cuenta
                  </button>
                  <button type="button" class="icon-btn" data-action="edit-deuda" data-deuda-id="${escapeHtml(plan.id)}" title="Editar cliente o concepto" aria-label="Editar plan">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                  <button type="button" class="icon-btn btn-delete" data-action="delete-deuda" data-deuda-id="${escapeHtml(plan.id)}" title="Eliminar plan de pagos" aria-label="Eliminar plan">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="cuotas-list">
                ${cuotasHtml}
              </div>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  /* ==========================================================================
     RENDERIZADO DE AUDIENCIAS Y VENCIMIENTOS (CALENDARIO + LISTA CRONOLÓGICA)
     ========================================================================== */

  function renderAudienciasSection() {
    renderAudienciasCalendar();
    renderAudienciasList();
  }

  function renderAudienciasCalendar() {
    const year = state.calendarYear;
    const month = state.calendarMonth;
    const todayStr = getLocalDateStr();

    const monthDate = new Date(year, month, 1);
    const rawMonthLabel = monthDate.toLocaleDateString('es-AR', {
      month: 'long',
      year: 'numeric'
    });
    dom.calendarMonthLabel.textContent = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1);

    // Agrupamos audiencias y vencimientos por fecha para diferenciarlos visualmente
    const byDate = new Map();
    state.audiencias.forEach((item) => {
      if (!byDate.has(item.fecha)) {
        byDate.set(item.fecha, { audPending: 0, vencPending: 0, done: 0 });
      }
      const entry = byDate.get(item.fecha);
      if (item.realizada) {
        entry.done += 1;
      } else if (item.tipo === 'vencimiento') {
        entry.vencPending += 1;
      } else {
        entry.audPending += 1;
      }
    });

    // Lunes = 0 .. Domingo = 6
    const firstDayOfWeek = (monthDate.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

    const cellsHtml = [];
    for (let i = 0; i < totalCells; i += 1) {
      const cellDate = new Date(year, month, 1 - firstDayOfWeek + i);
      const cellStr = getLocalDateStr(cellDate);
      const isOutside = cellDate.getMonth() !== month;
      const isToday = cellStr === todayStr;
      const isSelected = cellStr === state.selectedCalendarDate;
      const counts = byDate.get(cellStr);

      let indicatorHtml = '';
      if (counts) {
        const totalPending = counts.audPending + counts.vencPending;
        if (totalPending > 0) {
          const dots = [];
          if (counts.audPending > 0) {
            dots.push(`<span class="cal-dot ${isToday ? 'dot-urgent-today' : ''}"></span>`);
          }
          if (counts.vencPending > 0) {
            dots.push(`<span class="cal-dot dot-vencimiento"></span>`);
          }
          if (totalPending > 1) {
            dots.push(`<span class="cal-count-mini">${totalPending}</span>`);
          }
          indicatorHtml = dots.join('');
        } else if (counts.done > 0) {
          indicatorHtml = `<span class="cal-dot dot-done-only"></span>`;
        }
      }

      const classes = [
        'cal-day',
        isOutside ? 'is-outside' : '',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : ''
      ].filter(Boolean).join(' ');

      let tooltip = formatAudienciaDateShort(cellStr);
      if (counts) {
        const parts = [];
        if (counts.audPending > 0) parts.push(`${counts.audPending} ${counts.audPending === 1 ? 'audiencia' : 'audiencias'}`);
        if (counts.vencPending > 0) parts.push(`${counts.vencPending} ${counts.vencPending === 1 ? 'vencimiento' : 'vencimientos'}`);
        if (counts.done > 0) parts.push(`${counts.done} realizados`);
        tooltip = `${tooltip} — ${parts.join(', ')}`;
      }

      cellsHtml.push(`
        <button
          type="button"
          class="${classes}"
          data-action="select-cal-date"
          data-date="${cellStr}"
          title="${escapeHtml(tooltip)}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <span>${cellDate.getDate()}</span>
          <span class="cal-day-indicators">${indicatorHtml}</span>
        </button>
      `);
    }

    dom.calendarGrid.innerHTML = cellsHtml.join('');
    dom.clearCalendarDateBtn.classList.toggle('hidden', !state.selectedCalendarDate);
  }

  function renderAudienciasList() {
    const todayStr = getLocalDateStr();
    const isRealizadas = state.audienciasFilter === 'realizadas';
    const typeFilter = state.audienciasTypeFilter; // 'todos' | 'audiencia' | 'vencimiento'
    const selectedDate = state.selectedCalendarDate;
    const query = state.searchQuery.trim();

    document.querySelectorAll('[data-aud-filter]').forEach((btn) => {
      const active = btn.dataset.audFilter === state.audienciasFilter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    document.querySelectorAll('[data-aud-type]').forEach((btn) => {
      const active = btn.dataset.audType === typeFilter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    let items = state.audiencias.filter((item) => (isRealizadas ? item.realizada : !item.realizada));

    if (typeFilter !== 'todos') {
      items = items.filter((item) => item.tipo === typeFilter);
    }

    if (selectedDate) {
      items = items.filter((item) => item.fecha === selectedDate);
    }

    if (query) {
      items = items.filter((item) => matchesAudienciaSearch(item, query));
    }

    items.sort((a, b) => {
      const keyA = `${a.fecha} ${a.hora || '00:00'}`;
      const keyB = `${b.fecha} ${b.hora || '00:00'}`;
      return isRealizadas ? keyB.localeCompare(keyA) : keyA.localeCompare(keyB);
    });

    const titleMap = {
      todos: isRealizadas ? 'Audiencias y Vencimientos Realizados' : 'Próximas Audiencias y Vencimientos',
      audiencia: isRealizadas ? 'Audiencias Realizadas' : 'Próximas Audiencias',
      vencimiento: isRealizadas ? 'Vencimientos Realizados' : 'Próximos Vencimientos'
    };
    dom.audienciasListTitle.textContent = titleMap[typeFilter] || titleMap.todos;
    dom.audienciasListCount.textContent = String(items.length);

    if (selectedDate) {
      const label = formatAudienciaDateLong(selectedDate);
      dom.audienciasDateBannerText.textContent = `Filtrando fecha: ${label.charAt(0).toUpperCase()}${label.slice(1)}`;
      dom.audienciasDateBanner.classList.remove('hidden');
    } else {
      dom.audienciasDateBanner.classList.add('hidden');
    }

    if (items.length === 0) {
      let emptyMsg = isRealizadas
        ? 'Todavía no hay registros marcados como realizados.'
        : 'No hay audiencias ni vencimientos próximos cargados.';

      if (typeFilter === 'audiencia') {
        emptyMsg = isRealizadas ? 'No hay audiencias realizadas.' : 'No hay audiencias próximas cargadas.';
      } else if (typeFilter === 'vencimiento') {
        emptyMsg = isRealizadas ? 'No hay vencimientos realizados.' : 'No hay vencimientos próximos cargados.';
      }

      if (selectedDate) {
        emptyMsg = `No hay registros ${isRealizadas ? 'realizados' : 'próximos'} para el ${formatAudienciaDateShort(selectedDate)}.`;
      } else if (query) {
        emptyMsg = `No se encontraron audiencias ni vencimientos para «${query}».`;
      }

      dom.audienciasList.innerHTML = `
        <div class="column-empty">
          <span>${escapeHtml(emptyMsg)}</span>
          ${!isRealizadas
            ? `<div class="audiencias-topbar-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="new-audiencia">+ Nueva Audiencia</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="new-vencimiento">+ Nuevo Vencimiento</button>
              </div>`
            : ''}
        </div>
      `;
      return;
    }

    dom.audienciasList.innerHTML = items.map((item) => {
      const isVenc = item.tipo === 'vencimiento';
      const diff = diffCalendarDays(item.fecha, todayStr);
      let dayTagHtml = '';
      let cardStateClass = isVenc ? 'is-vencimiento-card' : '';

      if (item.realizada) {
        cardStateClass += ' is-done-card';
        dayTagHtml = `<span class="aud-day-tag">${isVenc ? 'Realizado' : 'Realizada'}</span>`;
      } else if (diff === 0) {
        cardStateClass += ' is-today-card';
        dayTagHtml = `<span class="aud-day-tag tag-hoy">HOY</span>`;
      } else if (diff === 1) {
        cardStateClass += ' is-tomorrow-card';
        dayTagHtml = `<span class="aud-day-tag tag-manana">MAÑANA</span>`;
      } else if (diff < 0) {
        cardStateClass += ' is-past-card';
        dayTagHtml = `<span class="aud-day-tag tag-pasada">${isVenc ? 'Vencido' : 'Pasada'}</span>`;
      } else {
        dayTagHtml = `<span class="aud-day-tag">En ${diff} días</span>`;
      }

      const typePillHtml = isVenc
        ? `<span class="event-type-pill pill-type-vencimiento">VENCIMIENTO</span>`
        : `<span class="event-type-pill pill-type-audiencia">AUDIENCIA</span>`;

      let metaRowHtml = '';
      if (isVenc) {
        const inicioShort = item.fechaInicio ? formatAudienciaDateShort(item.fechaInicio) : '';
        const diasLabel = item.diasHabiles
          ? `${item.diasHabiles} ${item.diasHabiles === 1 ? 'día hábil' : 'días hábiles'}`
          : '';
        const calcText = [inicioShort ? `Inicio ${inicioShort}` : '', diasLabel].filter(Boolean).join(' · ');
        metaRowHtml = `
          ${calcText ? `<span class="venc-info-pill">${escapeHtml(calcText)}</span>` : ''}
          ${item.fechaAjustadaManual ? `<span class="venc-info-pill is-manual">Fecha ajustada manualmente</span>` : ''}
        `;
      } else {
        const isVirtual = item.modalidad === 'virtual';
        const modPillHtml = isVirtual
          ? `
            <span class="mod-pill pill-virtual">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="23 7 16 12 23 17 23 7" />
                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
              </svg>
              <span>Virtual / Zoom</span>
            </span>
          `
          : `
            <span class="mod-pill pill-presencial">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span>Presencial</span>
            </span>
          `;

        let enlaceHtml = '';
        if (isVirtual && item.enlaceSala) {
          enlaceHtml = isValidHttpUrl(item.enlaceSala)
            ? `<a href="${escapeHtml(item.enlaceSala)}" target="_blank" rel="noopener noreferrer" class="aud-link-btn">Abrir sala ↗</a>`
            : `<span class="aud-sala-text">${highlightMatch(item.enlaceSala, query)}</span>`;
        }
        metaRowHtml = `${modPillHtml}${enlaceHtml}`;
      }

      const doneBtnHtml = item.realizada
        ? `<button type="button" class="btn-restore" data-action="reopen-audiencia" data-aud-id="${escapeHtml(item.id)}">Restaurar</button>`
        : `
          <button type="button" class="btn-urgent-done" data-action="done-audiencia" data-aud-id="${escapeHtml(item.id)}" title="Marcar como ${isVenc ? 'realizado' : 'realizada'}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>${isVenc ? 'Realizado' : 'Realizada'}</span>
          </button>
        `;

      const timeDisplayHtml = isVenc
        ? `<div class="aud-hora is-venc-label">Vence</div>`
        : `<div class="aud-hora">${escapeHtml(item.hora)} hs</div>`;

      const subtitleText = isVenc ? item.detalle : item.tipoOrganismo;

      return `
        <article class="audiencia-card ${cardStateClass.trim()}" data-aud-id="${escapeHtml(item.id)}">
          <div class="aud-datetime-col">
            ${dayTagHtml}
            ${timeDisplayHtml}
            <div class="aud-fecha-sub">${escapeHtml(formatAudienciaDateShort(item.fecha))}</div>
          </div>

          <div class="aud-main-col">
            <div class="aud-type-row">
              ${typePillHtml}
              <h4 class="aud-caratula">${highlightMatch(item.caratula, query)}</h4>
            </div>
            <p class="aud-tipo">${highlightMatch(subtitleText, query)}</p>
            <div class="aud-meta-row">
              ${metaRowHtml}
            </div>
          </div>

          <div class="aud-actions-col">
            ${doneBtnHtml}
            <button type="button" class="icon-btn" data-action="edit-audiencia" data-aud-id="${escapeHtml(item.id)}" title="Editar" aria-label="Editar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
            <button type="button" class="icon-btn btn-delete" data-action="delete-audiencia" data-aud-id="${escapeHtml(item.id)}" title="Eliminar" aria-label="Eliminar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderCloudModalDetails() {
    const statusTitles = {
      connected: 'Conectado a Firebase Firestore en tiempo real',
      local: 'Modo Local activo (Firestore pendiente de configuración)',
      offline: 'Trabajando sin conexión (caché local)',
      error: 'Error de conexión o permisos en Firestore'
    };

    dom.cloudDetailBox.innerHTML = `
      <strong>${escapeHtml(statusTitles[state.cloudStatus] || 'Estado de conexión')}</strong>
      <div>${escapeHtml(state.cloudMessage)}</div>
    `;
  }

  /* ==========================================================================
     MODALES (CREAR / EDITAR / HISTORIAL / RESPALDO / NUBE)
     ========================================================================== */

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
  }

  function openNewTaskModal(materiaId) {
    dom.taskIdInput.value = '';
    dom.taskTipoInput.value = 'materia';
    dom.taskMateriaInput.value = materiaId;
    dom.taskModalSubtitle.textContent = MATERIA_MAP[materiaId] || 'Materia';
    dom.taskModalTitle.textContent = 'Nueva Tarea';
    dom.taskCaratulaLabel.textContent = 'Carátula / Cliente';
    dom.taskCaratulaInput.value = '';
    dom.taskAccionInput.value = '';
    dom.taskAccionInput.required = true;
    dom.taskAccionGroup.classList.remove('hidden');
    dom.taskEstadoGroup.classList.remove('hidden');
    dom.taskPrioridadGroup.classList.remove('hidden');
    dom.taskSubmitBtn.textContent = 'Crear tarea';

    const radio = dom.taskForm.querySelector('input[name="taskEstado"][value="pendiente"]');
    if (radio) radio.checked = true;
    const prioRadio = dom.taskForm.querySelector('input[name="taskPrioridad"][value="media"]');
    if (prioRadio) prioRadio.checked = true;

    openModal('taskModal');
    setTimeout(() => dom.taskCaratulaInput.focus(), 40);
  }

  function openEditTaskModal(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    const isUrgent = task.tipo === 'urgente';
    dom.taskIdInput.value = task.id;
    dom.taskTipoInput.value = task.tipo;
    dom.taskMateriaInput.value = task.materia || '';
    dom.taskModalSubtitle.textContent = isUrgent ? 'Urgente' : (MATERIA_MAP[task.materia] || 'Materia');
    dom.taskModalTitle.textContent = isUrgent ? 'Editar Urgencia' : 'Editar Tarea';
    dom.taskCaratulaLabel.textContent = isUrgent ? 'Descripción de la urgencia' : 'Carátula / Cliente';
    dom.taskCaratulaInput.value = task.caratula;
    dom.taskAccionInput.value = task.accion || '';
    dom.taskSubmitBtn.textContent = 'Guardar cambios';

    if (isUrgent) {
      dom.taskAccionInput.required = false;
      dom.taskAccionGroup.classList.add('hidden');
      dom.taskEstadoGroup.classList.add('hidden');
      dom.taskPrioridadGroup.classList.add('hidden');
    } else {
      dom.taskAccionInput.required = true;
      dom.taskAccionGroup.classList.remove('hidden');
      dom.taskEstadoGroup.classList.remove('hidden');
      dom.taskPrioridadGroup.classList.remove('hidden');
      const radio = dom.taskForm.querySelector(`input[name="taskEstado"][value="${task.estado}"]`);
      if (radio) radio.checked = true;
      const prio = normalizePrioridad(task.prioridad);
      const prioRadio = dom.taskForm.querySelector(`input[name="taskPrioridad"][value="${prio}"]`);
      if (prioRadio) prioRadio.checked = true;
    }

    openModal('taskModal');
    setTimeout(() => dom.taskCaratulaInput.focus(), 40);
  }

  async function handleTaskFormSubmit(event) {
    event.preventDefault();

    const id = dom.taskIdInput.value.trim();
    const tipo = dom.taskTipoInput.value === 'urgente' ? 'urgente' : 'materia';
    const materia = tipo === 'materia' ? dom.taskMateriaInput.value : null;
    const caratula = dom.taskCaratulaInput.value.trim();
    const accion = tipo === 'materia' ? dom.taskAccionInput.value.trim() : '';
    const selectedEstado = dom.taskForm.querySelector('input[name="taskEstado"]:checked');
    const estado = selectedEstado ? selectedEstado.value : 'pendiente';
    const selectedPrioridad = dom.taskForm.querySelector('input[name="taskPrioridad"]:checked');
    const prioridad = normalizePrioridad(selectedPrioridad ? selectedPrioridad.value : 'media');

    if (!caratula) {
      dom.taskCaratulaInput.focus();
      return;
    }
    if (tipo === 'materia' && !accion) {
      dom.taskAccionInput.focus();
      return;
    }

    try {
      if (id) {
        await updateTaskFields(id, { caratula, accion, estado, prioridad });
        showToast('Cambios guardados correctamente.', 'success');
      } else {
        const now = Date.now();
        await persistTask({
          id: generateId(),
          tipo,
          materia,
          caratula,
          accion,
          estado,
          prioridad,
          completada: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null
        });
        showToast(`Tarea agregada en ${MATERIA_MAP[materia]}.`, 'success');
      }
      closeModal('taskModal');
    } catch (_) {
      // Ya notificado
    }
  }

  function updateAudienciaModalidadField() {
    const selected = dom.audienciaForm.querySelector('input[name="audModalidad"]:checked');
    const isVirtual = selected && selected.value === 'virtual';
    dom.audEnlaceGroup.classList.toggle('hidden', !isVirtual);
  }

  function openNewAudienciaModal() {
    dom.audIdInput.value = '';
    dom.audienciaModalTitle.textContent = 'Nueva Audiencia';
    dom.audFechaInput.value = state.selectedCalendarDate || getLocalDateStr();
    dom.audHoraInput.value = '09:30';
    dom.audCaratulaInput.value = '';
    dom.audTipoInput.value = '';
    dom.audEnlaceInput.value = '';
    dom.audSubmitBtn.textContent = 'Guardar audiencia';

    const radio = dom.audienciaForm.querySelector('input[name="audModalidad"][value="presencial"]');
    if (radio) radio.checked = true;
    updateAudienciaModalidadField();

    openModal('audienciaModal');
    setTimeout(() => dom.audCaratulaInput.focus(), 40);
  }

  function openEditAgendaItemModal(itemId) {
    const item = state.audiencias.find((a) => a.id === itemId);
    if (!item) return;
    if (item.tipo === 'vencimiento') {
      openEditVencimientoModal(item);
    } else {
      openEditAudienciaModal(item);
    }
  }

  function openEditAudienciaModal(aud) {
    if (!aud) return;

    dom.audIdInput.value = aud.id;
    dom.audienciaModalTitle.textContent = 'Editar Audiencia';
    dom.audFechaInput.value = aud.fecha;
    dom.audHoraInput.value = aud.hora;
    dom.audCaratulaInput.value = aud.caratula;
    dom.audTipoInput.value = aud.tipoOrganismo;
    dom.audEnlaceInput.value = aud.enlaceSala || '';
    dom.audSubmitBtn.textContent = 'Guardar cambios';

    const radio = dom.audienciaForm.querySelector(`input[name="audModalidad"][value="${aud.modalidad}"]`);
    if (radio) radio.checked = true;
    updateAudienciaModalidadField();

    openModal('audienciaModal');
    setTimeout(() => dom.audCaratulaInput.focus(), 40);
  }

  async function handleAudienciaFormSubmit(event) {
    event.preventDefault();

    const id = dom.audIdInput.value.trim();
    const fecha = dom.audFechaInput.value.trim();
    const hora = dom.audHoraInput.value.trim();
    const caratula = dom.audCaratulaInput.value.trim();
    const tipoOrganismo = dom.audTipoInput.value.trim();
    const selectedMod = dom.audienciaForm.querySelector('input[name="audModalidad"]:checked');
    const modalidad = selectedMod && selectedMod.value === 'virtual' ? 'virtual' : 'presencial';
    const enlaceSala = modalidad === 'virtual' ? dom.audEnlaceInput.value.trim() : '';

    if (!fecha || !hora || !caratula || !tipoOrganismo) return;

    try {
      if (id) {
        await updateAudienciaFields(id, {
          tipo: 'audiencia',
          fecha,
          hora,
          caratula,
          tipoOrganismo,
          modalidad,
          enlaceSala
        });
        showToast('Audiencia actualizada correctamente.', 'success');
      } else {
        const now = Date.now();
        await persistAudiencia({
          id: generateId('aud'),
          tipo: 'audiencia',
          fecha,
          hora,
          caratula,
          tipoOrganismo,
          modalidad,
          enlaceSala,
          realizada: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null
        });
        showToast('Audiencia agendada.', 'success');
      }

      const parts = parseDateStr(fecha);
      if (parts) {
        state.calendarYear = parts.y;
        state.calendarMonth = parts.m - 1;
      }

      closeModal('audienciaModal');
      if (state.activeView === 'audiencias') {
        renderAudienciasSection();
      }
    } catch (_) {
      // Ya notificado
    }
  }

  function syncQuickDaysChips() {
    const val = String(dom.vencDiasInput.value || '').trim();
    document.querySelectorAll('[data-quick-days]').forEach((chip) => {
      chip.classList.toggle('is-selected', chip.dataset.quickDays === val);
    });
  }

  function recalculateVencimientoDate() {
    const startStr = dom.vencInicioInput.value;
    const dias = Math.max(1, parseInt(dom.vencDiasInput.value, 10) || 1);
    if (!parseDateStr(startStr)) return;

    const calculated = addBusinessDays(startStr, dias);
    dom.vencFechaFinalInput.value = calculated;
    dom.vencCalcHint.textContent = `Calculada automáticamente (+${dias} ${dias === 1 ? 'día hábil' : 'días hábiles'}, omitiendo sábados y domingos). Podés ajustarla si hay feriados.`;
    syncQuickDaysChips();
  }

  function openNewVencimientoModal() {
    dom.vencIdInput.value = '';
    dom.vencimientoModalTitle.textContent = 'Nuevo Vencimiento';
    dom.vencCaratulaInput.value = '';
    dom.vencDetalleInput.value = '';
    dom.vencInicioInput.value = getLocalDateStr();
    dom.vencDiasInput.value = '5';
    dom.vencSubmitBtn.textContent = 'Guardar vencimiento';

    recalculateVencimientoDate();
    openModal('vencimientoModal');
    setTimeout(() => dom.vencCaratulaInput.focus(), 40);
  }

  function openEditVencimientoModal(venc) {
    if (!venc) return;

    dom.vencIdInput.value = venc.id;
    dom.vencimientoModalTitle.textContent = 'Editar Vencimiento';
    dom.vencCaratulaInput.value = venc.caratula;
    dom.vencDetalleInput.value = venc.detalle || venc.tipoOrganismo || '';
    dom.vencInicioInput.value = venc.fechaInicio || venc.fecha;
    dom.vencDiasInput.value = String(venc.diasHabiles || 5);
    dom.vencFechaFinalInput.value = venc.fecha;
    dom.vencSubmitBtn.textContent = 'Guardar cambios';

    syncQuickDaysChips();
    const autoDate = addBusinessDays(dom.vencInicioInput.value, dom.vencDiasInput.value);
    dom.vencCalcHint.textContent = venc.fecha !== autoDate
      ? `Fecha ajustada manualmente (cálculo automático: ${formatAudienciaDateShort(autoDate)}).`
      : 'Calculada sumando días hábiles (sin sábados ni domingos). Podés ajustarla si hay feriados.';

    openModal('vencimientoModal');
    setTimeout(() => dom.vencCaratulaInput.focus(), 40);
  }

  async function handleVencimientoFormSubmit(event) {
    event.preventDefault();

    const id = dom.vencIdInput.value.trim();
    const caratula = dom.vencCaratulaInput.value.trim();
    const detalle = dom.vencDetalleInput.value.trim();
    const fechaInicio = dom.vencInicioInput.value.trim();
    const diasHabiles = Math.max(1, parseInt(dom.vencDiasInput.value, 10) || 1);
    const fecha = dom.vencFechaFinalInput.value.trim();

    if (!caratula || !detalle || !parseDateStr(fechaInicio) || !parseDateStr(fecha)) return;

    const autoDate = addBusinessDays(fechaInicio, diasHabiles);
    const fechaAjustadaManual = fecha !== autoDate;

    try {
      if (id) {
        await updateAudienciaFields(id, {
          tipo: 'vencimiento',
          caratula,
          detalle,
          tipoOrganismo: detalle,
          fechaInicio,
          diasHabiles,
          fecha,
          hora: '',
          fechaAjustadaManual
        });
        showToast('Vencimiento actualizado correctamente.', 'success');
      } else {
        const now = Date.now();
        await persistAudiencia({
          id: generateId('venc'),
          tipo: 'vencimiento',
          caratula,
          detalle,
          tipoOrganismo: detalle,
          fechaInicio,
          diasHabiles,
          fecha,
          hora: '',
          fechaAjustadaManual,
          modalidad: 'presencial',
          enlaceSala: '',
          realizada: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null
        });
        showToast('Vencimiento agendado.', 'success');
      }

      const parts = parseDateStr(fecha);
      if (parts) {
        state.calendarYear = parts.y;
        state.calendarMonth = parts.m - 1;
      }

      closeModal('vencimientoModal');
      if (state.activeView === 'audiencias') {
        renderAudienciasSection();
      }
    } catch (_) {
      // Ya notificado
    }
  }

  /* ==========================================================================
     MODALES Y ACCIONES DE DEUDAS + RECIBO IMPRIMIBLE
     ========================================================================== */

  function updateDeudaPreview() {
    const monto = roundMoney(dom.deudaMontoInput.value);
    const cant = Math.max(1, Math.min(120, parseInt(dom.deudaCuotasInput.value, 10) || 1));
    const inicio = dom.deudaInicioInput.value || getLocalDateStr();
    const per = dom.deudaPeriodicidadInput.value || 'mensual';

    if (monto <= 0) {
      dom.deudaPreviewBox.textContent = 'Ingresá monto total y cantidad de cuotas para ver el cálculo.';
      return;
    }

    const preview = generateCuotas(monto, cant, inicio, per);
    const first = preview[0];
    const last = preview[preview.length - 1];
    if (cant === 1) {
      dom.deudaPreviewBox.innerHTML = `<strong>1 cuota única</strong> de <strong>${escapeHtml(formatCurrency(first.monto))}</strong> (vto. ${escapeHtml(formatDateSlash(first.fechaVencimiento))}).`;
    } else if (first.monto !== last.monto) {
      dom.deudaPreviewBox.innerHTML = `<strong>${cant - 1} cuotas</strong> de <strong>${escapeHtml(formatCurrency(first.monto))}</strong> + última cuota ajustada de <strong>${escapeHtml(formatCurrency(last.monto))}</strong> (total exacto: ${escapeHtml(formatCurrency(monto))} · último vto. ${escapeHtml(formatDateSlash(last.fechaVencimiento))}).`;
    } else {
      dom.deudaPreviewBox.innerHTML = `<strong>${cant} cuotas</strong> de <strong>${escapeHtml(formatCurrency(first.monto))}</strong> cada una (${escapeHtml(PERIODICIDAD_LABEL[per] || 'Mensual')} · último vto. ${escapeHtml(formatDateSlash(last.fechaVencimiento))}).`;
    }
  }

  function openNewDeudaModal() {
    dom.deudaIdInput.value = '';
    dom.deudaModalTitle.textContent = 'Nuevo Plan de Pagos';
    dom.deudaClienteInput.value = '';
    dom.deudaConceptoInput.value = 'Honorarios';
    dom.deudaMontoInput.value = '';
    dom.deudaCuotasInput.value = '3';
    dom.deudaInicioInput.value = getLocalDateStr();
    dom.deudaPeriodicidadInput.value = 'mensual';
    dom.deudaPlanSetupFields.classList.remove('hidden');
    dom.deudaMontoInput.required = true;
    dom.deudaCuotasInput.required = true;
    dom.deudaInicioInput.required = true;
    dom.deudaSubmitBtn.textContent = 'Crear plan de pagos';

    updateDeudaPreview();
    openModal('deudaModal');
    setTimeout(() => dom.deudaClienteInput.focus(), 40);
  }

  function openEditDeudaModal(deudaId) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;

    dom.deudaIdInput.value = plan.id;
    dom.deudaModalTitle.textContent = 'Editar Plan de Pagos';
    dom.deudaClienteInput.value = plan.cliente;
    dom.deudaConceptoInput.value = plan.concepto;
    dom.deudaPlanSetupFields.classList.add('hidden');
    dom.deudaMontoInput.required = false;
    dom.deudaCuotasInput.required = false;
    dom.deudaInicioInput.required = false;
    dom.deudaSubmitBtn.textContent = 'Guardar cambios';

    openModal('deudaModal');
    setTimeout(() => dom.deudaClienteInput.focus(), 40);
  }

  async function handleDeudaFormSubmit(event) {
    event.preventDefault();

    const id = dom.deudaIdInput.value.trim();
    const cliente = dom.deudaClienteInput.value.trim();
    const concepto = dom.deudaConceptoInput.value.trim();
    if (!cliente || !concepto) return;

    try {
      if (id) {
        await updateDeudaFields(id, { cliente, concepto });
        showToast('Plan actualizado correctamente.', 'success');
      } else {
        const montoTotal = roundMoney(dom.deudaMontoInput.value);
        const cantidadCuotas = Math.max(1, Math.min(120, parseInt(dom.deudaCuotasInput.value, 10) || 1));
        const fechaInicio = dom.deudaInicioInput.value.trim() || getLocalDateStr();
        const periodicidad = dom.deudaPeriodicidadInput.value || 'mensual';
        if (montoTotal <= 0) {
          dom.deudaMontoInput.focus();
          return;
        }

        const cuotas = generateCuotas(montoTotal, cantidadCuotas, fechaInicio, periodicidad);
        const now = Date.now();
        await persistDeuda({
          id: generateId('deuda'),
          cliente,
          concepto,
          montoTotal,
          cantidadCuotas: cuotas.length,
          fechaInicio,
          periodicidad,
          cuotas,
          createdAt: now,
          updatedAt: now
        });
        showToast(`Plan de pagos creado (${cuotas.length} ${cuotas.length === 1 ? 'cuota' : 'cuotas'}).`, 'success');
      }
      closeModal('deudaModal');
    } catch (_) {
      // Ya notificado
    }
  }

  async function handleDeleteDeuda(deudaId) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;

    const confirmed = window.confirm(
      `¿Eliminar el plan de pagos de "${plan.cliente}" (${plan.concepto})?\n\nEsta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      await deleteDeudaPermanently(deudaId);
      showToast('Plan de pagos eliminado.', 'warning');
    } catch (_) {
      // Ya notificado
    }
  }

  function updatePagoExcedentePreview() {
    const deudaId = dom.pagoDeudaIdInput.value.trim();
    const cuotaNum = Number(dom.pagoCuotaNumInput.value);
    const mode = dom.pagoModeInput.value === 'edit' ? 'edit' : 'add';
    const plan = state.deudas.find((d) => d.id === deudaId);
    const importe = roundMoney(dom.pagoMontoInput.value);

    if (!plan || importe <= 0) {
      dom.pagoExcedentePreview.classList.add('hidden');
      return;
    }

    const simulated = applyPaymentWithOverpayment(
      plan.cuotas,
      cuotaNum,
      importe,
      { fechaPago: dom.pagoFechaInput.value || getLocalDateStr(), medioPago: '', nota: '', numeroRecibo: '' },
      mode
    );

    if (simulated.newImputaciones.length === 0 && simulated.saldoAFavor <= 0.005) {
      dom.pagoExcedentePreview.classList.add('hidden');
      return;
    }

    const note = buildImputacionNote(simulated.newImputaciones, simulated.saldoAFavor);
    dom.pagoExcedentePreview.innerHTML = `<strong>Imputación automática del excedente:</strong> ${escapeHtml(note)}.`;
    dom.pagoExcedentePreview.classList.remove('hidden');
  }

  function openPagoModal(deudaId, cuotaNum, mode = 'add') {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;
    const cuota = plan.cuotas.find((c) => c.numero === Number(cuotaNum));
    if (!cuota) return;

    const isEdit = mode === 'edit';
    const remaining = Math.max(0, roundMoney(cuota.monto - cuota.montoPagado));
    dom.pagoDeudaIdInput.value = plan.id;
    dom.pagoCuotaNumInput.value = String(cuota.numero);
    dom.pagoModeInput.value = isEdit ? 'edit' : 'add';
    dom.pagoModalSubtitle.textContent = `${plan.cliente} · ${plan.concepto}`;

    if (isEdit) {
      dom.pagoModalTitle.textContent = `Editar pago — Cuota ${cuota.numero}`;
      dom.pagoSummaryBox.innerHTML = `Valor de la cuota: <strong>${escapeHtml(formatCurrency(cuota.monto))}</strong>. Podés modificar el importe abonado (incluso por encima de la cuota para imputar el excedente a las siguientes).`;
      dom.pagoMontoInput.value = String(cuota.montoRecibido > 0 ? cuota.montoRecibido : cuota.montoPagado || cuota.monto);
      dom.pagoFechaInput.value = cuota.fechaPago || getLocalDateStr();
    } else {
      dom.pagoModalTitle.textContent = cuota.montoPagado > 0
        ? `Completar pago — Cuota ${cuota.numero}`
        : `Registrar cobro — Cuota ${cuota.numero}`;
      dom.pagoSummaryBox.innerHTML = cuota.montoPagado > 0
        ? `Monto de cuota: <strong>${escapeHtml(formatCurrency(cuota.monto))}</strong> · Ya abonado: <strong>${escapeHtml(formatCurrency(cuota.montoPagado))}</strong> · Saldo de cuota: <strong>${escapeHtml(formatCurrency(remaining))}</strong>. Si abonás más, el excedente se imputa a las cuotas siguientes.`
        : `Monto de la cuota: <strong>${escapeHtml(formatCurrency(cuota.monto))}</strong> (vto. ${escapeHtml(formatDateSlash(cuota.fechaVencimiento))}). Podés ingresar un monto <strong>parcial</strong> o <strong>superior</strong> (el excedente se imputa automáticamente a las cuotas siguientes).`;
      dom.pagoMontoInput.value = remaining > 0 ? String(remaining) : String(cuota.monto);
      dom.pagoFechaInput.value = getLocalDateStr();
    }

    // Sin límite máximo para permitir pagos superiores a la cuota
    dom.pagoMontoInput.removeAttribute('max');
    dom.pagoMedioInput.value = cuota.medioPago || '';
    dom.pagoNotaInput.value = cuota.nota || '';

    document.querySelectorAll('[data-quick-medio]').forEach((chip) => {
      chip.classList.toggle('is-selected', chip.dataset.quickMedio === dom.pagoMedioInput.value);
    });

    updatePagoExcedentePreview();
    openModal('pagoModal');
    setTimeout(() => dom.pagoMontoInput.focus(), 40);
  }

  async function handlePagoFormSubmit(event) {
    event.preventDefault();

    const deudaId = dom.pagoDeudaIdInput.value.trim();
    const cuotaNum = Number(dom.pagoCuotaNumInput.value);
    const mode = dom.pagoModeInput.value === 'edit' ? 'edit' : 'add';
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;

    const importe = roundMoney(dom.pagoMontoInput.value);
    const fechaPago = dom.pagoFechaInput.value.trim() || getLocalDateStr();
    const medioPago = dom.pagoMedioInput.value.trim();
    const nota = dom.pagoNotaInput.value.trim();
    if (importe <= 0) return;

    const result = applyPaymentWithOverpayment(
      plan.cuotas,
      cuotaNum,
      importe,
      {
        fechaPago,
        medioPago,
        nota,
        numeroRecibo: generateReceiptNumber(plan, cuotaNum)
      },
      mode
    );

    const target = result.cuotas.find((c) => c.numero === cuotaNum);
    try {
      await updateDeudaFields(deudaId, { cuotas: result.cuotas });
      closeModal('pagoModal');
      if (result.newImputaciones.length > 0 || result.saldoAFavor > 0.005) {
        const impSummary = buildImputacionNote(result.newImputaciones, result.saldoAFavor);
        showToast(`Cobro de ${formatCurrency(importe)} guardado. ${impSummary}.`, 'success');
      } else if (target && target.pagada) {
        showToast(`Cuota ${cuotaNum} marcada como pagada (${formatCurrency(importe)}).`, 'success');
      } else {
        showToast(`Pago parcial de ${formatCurrency(importe)} registrado en Cuota ${cuotaNum}.`, 'info');
      }
    } catch (_) {
      // Ya notificado
    }
  }

  async function handleToggleCuotaCheckbox(deudaId, cuotaNum) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;
    const cuota = plan.cuotas.find((c) => c.numero === Number(cuotaNum));
    if (!cuota) return;

    if (!cuota.pagada) {
      openPagoModal(deudaId, cuotaNum, 'add');
      return;
    }

    const extraWarning = Array.isArray(cuota.imputaciones) && cuota.imputaciones.length > 0
      ? '\nTambién se revertirá el excedente imputado a las cuotas siguientes.'
      : '';

    const confirmed = window.confirm(
      `¿Desmarcar la Cuota ${cuota.numero} de "${plan.cliente}" como pagada?\n\nSe quitará el registro de cobro de esta cuota.${extraWarning}`
    );
    if (!confirmed) return;

    const updatedCuotas = plan.cuotas.map((c) => ({
      ...c,
      imputaciones: Array.isArray(c.imputaciones) ? c.imputaciones.map((x) => ({ ...x })) : []
    }));
    revertCuotaPaymentInList(updatedCuotas, cuota.numero);

    try {
      await updateDeudaFields(deudaId, { cuotas: updatedCuotas });
      showToast(`Cuota ${cuota.numero} restaurada a pendiente.`, 'info');
    } catch (_) {
      // Ya notificado
    }
  }

  function openCuotaEditModal(deudaId, cuotaNum) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;
    const cuota = plan.cuotas.find((c) => c.numero === Number(cuotaNum));
    if (!cuota) return;

    dom.cuotaEditDeudaIdInput.value = plan.id;
    dom.cuotaEditNumInput.value = String(cuota.numero);
    dom.cuotaEditSubtitle.textContent = `${plan.cliente} · ${plan.concepto}`;
    dom.cuotaEditModalTitle.textContent = `Editar Cuota ${cuota.numero}`;
    dom.cuotaEditMontoInput.value = String(cuota.monto);
    dom.cuotaEditFechaInput.value = cuota.fechaVencimiento;

    openModal('cuotaEditModal');
    setTimeout(() => dom.cuotaEditMontoInput.focus(), 40);
  }

  async function handleCuotaEditSubmit(event) {
    event.preventDefault();

    const deudaId = dom.cuotaEditDeudaIdInput.value.trim();
    const cuotaNum = Number(dom.cuotaEditNumInput.value);
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;

    const nuevoMonto = roundMoney(dom.cuotaEditMontoInput.value);
    const nuevaFecha = dom.cuotaEditFechaInput.value.trim();
    if (nuevoMonto <= 0 || !parseDateStr(nuevaFecha)) return;

    const updatedCuotas = plan.cuotas.map((c) => {
      if (c.numero !== cuotaNum) return c;
      const montoPagado = Math.min(c.montoPagado, nuevoMonto);
      const pagada = montoPagado >= nuevoMonto - 0.005;
      return {
        ...c,
        monto: nuevoMonto,
        fechaVencimiento: nuevaFecha,
        montoPagado,
        pagada
      };
    });

    const nuevoTotal = roundMoney(updatedCuotas.reduce((acc, c) => acc + c.monto, 0));

    try {
      await updateDeudaFields(deudaId, { cuotas: updatedCuotas, montoTotal: nuevoTotal });
      closeModal('cuotaEditModal');
      showToast(`Cuota ${cuotaNum} actualizada.`, 'success');
    } catch (_) {
      // Ya notificado
    }
  }

  function renderPrintableDocument() {
    const ctx = state.printContext;
    if (!ctx) return;

    const plan = state.deudas.find((d) => d.id === ctx.deudaId);
    if (!plan) return;
    const metrics = computeDeudaMetrics(plan);
    const todayFormatted = formatDateSlash(getLocalDateStr());

    if (ctx.type === 'recibo') {
      const cuota = plan.cuotas.find((c) => c.numero === ctx.cuotaNum);
      if (!cuota) return;

      const reciboNum = dom.printReciboNumInput.value.trim() || cuota.numeroRecibo || generateReceiptNumber(plan, cuota.numero);
      const fechaEmision = cuota.fechaPago ? formatDateSlash(cuota.fechaPago) : todayFormatted;
      const importeRecibo = cuota.montoRecibido > 0 ? cuota.montoRecibido : cuota.montoPagado;
      const cuotaDesc = cuota.pagada
        ? `Cuota ${cuota.numero} de ${metrics.totalCuotas}`
        : `Cuota ${cuota.numero} de ${metrics.totalCuotas} (Pago parcial)`;
      const medioTexto = [cuota.medioPago || 'No especificado', cuota.nota].filter(Boolean).join(' — ');
      const imputacionRowHtml = cuota.notaImputacion
        ? `
          <div class="sheet-field is-full">
            <span class="sheet-field-label">Imputación de pago</span>
            <span class="sheet-field-value">${escapeHtml(cuota.notaImputacion)}</span>
          </div>
        `
        : '';

      dom.printableDocument.innerHTML = `
        <header class="sheet-header">
          <div class="sheet-studio-line">${escapeHtml(STUDIO_PRINT_HEADER)}</div>
          <div class="sheet-doc-bar">
            <h1 class="sheet-doc-title">Recibo de Pago</h1>
            <div class="sheet-doc-meta">
              <span>N° <strong>${escapeHtml(reciboNum)}</strong></span>
              <span>Fecha: <strong>${escapeHtml(fechaEmision)}</strong></span>
            </div>
          </div>
        </header>

        <section class="sheet-grid">
          <div class="sheet-field is-full">
            <span class="sheet-field-label">Cliente / Carátula</span>
            <span class="sheet-field-value">${escapeHtml(plan.cliente)}</span>
          </div>
          <div class="sheet-field">
            <span class="sheet-field-label">Concepto</span>
            <span class="sheet-field-value">${escapeHtml(plan.concepto)}</span>
          </div>
          <div class="sheet-field">
            <span class="sheet-field-label">Cuota</span>
            <span class="sheet-field-value">${escapeHtml(cuotaDesc)}</span>
          </div>
          ${imputacionRowHtml}
          <div class="sheet-field is-full">
            <span class="sheet-field-label">Medio de pago / Observaciones</span>
            <span class="sheet-field-value">${escapeHtml(medioTexto)}</span>
          </div>
        </section>

        <div class="sheet-amount-box">
          <span class="sheet-amount-label">Importe abonado</span>
          <span class="sheet-amount-value">${escapeHtml(formatCurrency(importeRecibo))}</span>
        </div>

        <div class="sheet-balance-bar">
          <span>Saldo restante del plan (${metrics.pagadasCount}/${metrics.totalCuotas} cuotas saldadas):</span>
          <strong>${escapeHtml(formatCurrency(metrics.saldo))}</strong>
        </div>

        <footer class="sheet-signatures">
          <div class="sheet-sign-line">Firma</div>
          <div class="sheet-sign-line">Aclaración</div>
        </footer>
      `;
      return;
    }

    // Resumen / Estado de cuenta del plan completo
    const rowsHtml = plan.cuotas.map((c) => {
      const estado = c.pagada ? 'Pagada' : (c.montoPagado > 0 ? 'Parcial' : 'Pendiente');
      const obsParts = [c.medioPago, c.notaImputacion].filter(Boolean);
      return `
        <tr>
          <td>Cuota ${c.numero}</td>
          <td>${escapeHtml(formatDateSlash(c.fechaVencimiento))}</td>
          <td>${escapeHtml(formatCurrency(c.monto))}</td>
          <td>${escapeHtml(formatCurrency(c.montoPagado))}</td>
          <td>${estado}</td>
          <td>${c.fechaPago ? escapeHtml(formatDateSlash(c.fechaPago)) : '—'}</td>
          <td>${obsParts.length > 0 ? escapeHtml(obsParts.join(' · ')) : '—'}</td>
        </tr>
      `;
    }).join('');

    dom.printableDocument.innerHTML = `
      <header class="sheet-header">
        <div class="sheet-studio-line">${escapeHtml(STUDIO_PRINT_HEADER)}</div>
        <div class="sheet-doc-bar">
          <h1 class="sheet-doc-title">Resumen / Estado de Cuenta</h1>
          <div class="sheet-doc-meta">
            <span>Emitido: <strong>${escapeHtml(todayFormatted)}</strong></span>
          </div>
        </div>
      </header>

      <section class="sheet-grid">
        <div class="sheet-field is-full">
          <span class="sheet-field-label">Cliente / Carátula</span>
          <span class="sheet-field-value">${escapeHtml(plan.cliente)}</span>
        </div>
        <div class="sheet-field">
          <span class="sheet-field-label">Concepto</span>
          <span class="sheet-field-value">${escapeHtml(plan.concepto)}</span>
        </div>
        <div class="sheet-field">
          <span class="sheet-field-label">Plan y Progreso</span>
          <span class="sheet-field-value">${escapeHtml(PERIODICIDAD_LABEL[plan.periodicidad] || 'Mensual')} · ${metrics.pagadasCount}/${metrics.totalCuotas} cuotas saldadas</span>
        </div>
      </section>

      <div class="sheet-balance-bar" style="margin-bottom: 14px;">
        <span>Total pactado: <strong>${escapeHtml(formatCurrency(metrics.total))}</strong></span>
        <span>Cobrado: <strong>${escapeHtml(formatCurrency(metrics.cobrado))}</strong></span>
        <span>Saldo pendiente: <strong>${escapeHtml(formatCurrency(metrics.saldo))}</strong></span>
      </div>

      <table class="sheet-table">
        <thead>
          <tr>
            <th>Cuota</th>
            <th>Vencimiento</th>
            <th>Importe</th>
            <th>Abonado</th>
            <th>Estado</th>
            <th>Fecha pago</th>
            <th>Medio</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <footer class="sheet-signatures">
        <div class="sheet-sign-line">Firma</div>
        <div class="sheet-sign-line">Aclaración</div>
      </footer>
    `;
  }

  function openReceiptPreview(deudaId, cuotaNum) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;
    const cuota = plan.cuotas.find((c) => c.numero === Number(cuotaNum));
    if (!cuota) return;

    state.printContext = { type: 'recibo', deudaId: plan.id, cuotaNum: cuota.numero };
    dom.printModalTitle.textContent = `Recibo — Cuota ${cuota.numero}`;
    dom.printReciboNumInput.closest('.print-num-group').classList.remove('hidden');
    dom.printReciboNumInput.value = cuota.numeroRecibo || generateReceiptNumber(plan, cuota.numero);

    renderPrintableDocument();
    openModal('printModal');
  }

  function openStatementPreview(deudaId) {
    const plan = state.deudas.find((d) => d.id === deudaId);
    if (!plan) return;

    state.printContext = { type: 'resumen', deudaId: plan.id };
    dom.printModalTitle.textContent = 'Resumen / Estado de Cuenta';
    dom.printReciboNumInput.closest('.print-num-group').classList.add('hidden');

    renderPrintableDocument();
    openModal('printModal');
  }

  async function saveEditedReceiptNumberIfNeeded() {
    const ctx = state.printContext;
    if (!ctx || ctx.type !== 'recibo') return;
    const plan = state.deudas.find((d) => d.id === ctx.deudaId);
    if (!plan) return;
    const num = dom.printReciboNumInput.value.trim();
    if (!num) return;
    const cuota = plan.cuotas.find((c) => c.numero === ctx.cuotaNum);
    if (!cuota || cuota.numeroRecibo === num) return;

    const updatedCuotas = plan.cuotas.map((c) => (
      c.numero === ctx.cuotaNum ? { ...c, numeroRecibo: num } : c
    ));
    try {
      await updateDeudaFields(plan.id, { cuotas: updatedCuotas });
    } catch (_) {
      // No bloqueamos la impresión
    }
  }

  /* ==========================================================================
     EVENTOS Y ATAJOS
     ========================================================================== */

  function bindEvents() {
    // Navegación del Menú Lateral Izquierdo
    document.querySelectorAll('[data-nav-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveView(btn.dataset.navView);
      });
    });

    dom.sidebarCollapseBtn.addEventListener('click', () => {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      applySidebarState();
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, state.sidebarCollapsed ? '1' : '0');
      } catch (_) {
        // Ignorar
      }
    });

    dom.mobileMenuBtn.addEventListener('click', openMobileSidebar);
    dom.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    dom.goToAudienciasBannerBtn.addEventListener('click', () => {
      setActiveView('audiencias');
    });

    // Módulo Deudas: filtros, buscador rápido, acordeón, creación, cobros, edición y recibo imprimible
    document.querySelectorAll('[data-deuda-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.deudasFilter = btn.dataset.deudaFilter;
        renderDeudasSection();
      });
    });

    dom.deudasQuickSearchInput.addEventListener('input', (e) => {
      state.deudasSearch = e.target.value;
      renderDeudasSection();
    });

    dom.clearDeudasSearchBtn.addEventListener('click', () => {
      state.deudasSearch = '';
      dom.deudasQuickSearchInput.value = '';
      renderDeudasSection();
      dom.deudasQuickSearchInput.focus();
    });

    dom.expandAllDeudasBtn.addEventListener('click', () => {
      const { visible } = getVisibleDeudas();
      visible.forEach(({ plan }) => state.expandedDeudas.add(plan.id));
      renderDeudasSection();
    });

    dom.collapseAllDeudasBtn.addEventListener('click', () => {
      state.expandedDeudas.clear();
      renderDeudasSection();
    });

    dom.newDeudaBtn.addEventListener('click', openNewDeudaModal);

    dom.deudasList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, deudaId, cuotaNum } = btn.dataset;
      if (action === 'toggle-deuda-accordion') {
        if (state.expandedDeudas.has(deudaId)) state.expandedDeudas.delete(deudaId);
        else state.expandedDeudas.add(deudaId);
        renderDeudasSection();
        return;
      }
      if (action === 'new-deuda') openNewDeudaModal();
      if (action === 'edit-deuda') openEditDeudaModal(deudaId);
      if (action === 'delete-deuda') handleDeleteDeuda(deudaId);
      if (action === 'toggle-cuota') handleToggleCuotaCheckbox(deudaId, cuotaNum);
      if (action === 'open-pago') openPagoModal(deudaId, cuotaNum, 'add');
      if (action === 'edit-pago') openPagoModal(deudaId, cuotaNum, 'edit');
      if (action === 'edit-cuota') openCuotaEditModal(deudaId, cuotaNum);
      if (action === 'print-recibo') openReceiptPreview(deudaId, cuotaNum);
      if (action === 'print-resumen') openStatementPreview(deudaId);
    });

    dom.deudaMontoInput.addEventListener('input', updateDeudaPreview);
    dom.deudaCuotasInput.addEventListener('input', updateDeudaPreview);
    dom.deudaInicioInput.addEventListener('change', updateDeudaPreview);
    dom.deudaPeriodicidadInput.addEventListener('change', updateDeudaPreview);
    dom.deudaForm.addEventListener('submit', handleDeudaFormSubmit);

    document.querySelectorAll('[data-quick-medio]').forEach((chip) => {
      chip.addEventListener('click', () => {
        dom.pagoMedioInput.value = chip.dataset.quickMedio;
        document.querySelectorAll('[data-quick-medio]').forEach((c) => {
          c.classList.toggle('is-selected', c === chip);
        });
      });
    });

    dom.pagoMontoInput.addEventListener('input', updatePagoExcedentePreview);
    dom.pagoForm.addEventListener('submit', handlePagoFormSubmit);
    dom.cuotaEditForm.addEventListener('submit', handleCuotaEditSubmit);

    dom.printReciboNumInput.addEventListener('input', renderPrintableDocument);
    dom.printReciboNumInput.addEventListener('blur', saveEditedReceiptNumberIfNeeded);
    dom.printNowBtn.addEventListener('click', async () => {
      await saveEditedReceiptNumberIfNeeded();
      window.print();
    });

    // Notificaciones del navegador
    dom.enableNotifBtn.addEventListener('click', handleEnableNotificationsClick);

    // Calendario mensual de Audiencias y Vencimientos
    dom.calendarPrevBtn.addEventListener('click', () => {
      if (state.calendarMonth === 0) {
        state.calendarMonth = 11;
        state.calendarYear -= 1;
      } else {
        state.calendarMonth -= 1;
      }
      renderAudienciasCalendar();
    });

    dom.calendarNextBtn.addEventListener('click', () => {
      if (state.calendarMonth === 11) {
        state.calendarMonth = 0;
        state.calendarYear += 1;
      } else {
        state.calendarMonth += 1;
      }
      renderAudienciasCalendar();
    });

    dom.calendarTodayBtn.addEventListener('click', () => {
      const now = new Date();
      state.calendarYear = now.getFullYear();
      state.calendarMonth = now.getMonth();
      state.selectedCalendarDate = null;
      renderAudienciasSection();
    });

    dom.clearCalendarDateBtn.addEventListener('click', () => {
      state.selectedCalendarDate = null;
      renderAudienciasSection();
    });

    dom.showAllAudienciasBtn.addEventListener('click', () => {
      state.selectedCalendarDate = null;
      renderAudienciasSection();
    });

    dom.calendarGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="select-cal-date"]');
      if (!btn) return;
      const dateStr = btn.dataset.date;
      if (state.selectedCalendarDate === dateStr) {
        state.selectedCalendarDate = null;
      } else {
        state.selectedCalendarDate = dateStr;
        const parts = parseDateStr(dateStr);
        if (parts) {
          state.calendarYear = parts.y;
          state.calendarMonth = parts.m - 1;
        }
      }
      renderAudienciasSection();
    });

    // Filtros y acciones en Panel de Audiencias y Vencimientos
    document.querySelectorAll('[data-aud-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.audienciasTypeFilter = btn.dataset.audType;
        renderAudienciasList();
      });
    });

    document.querySelectorAll('[data-aud-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.audienciasFilter = btn.dataset.audFilter;
        renderAudienciasList();
      });
    });

    dom.newAudienciaPanelBtn.addEventListener('click', openNewAudienciaModal);
    dom.newVencimientoBtn.addEventListener('click', openNewVencimientoModal);

    dom.audienciasList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, audId } = btn.dataset;
      if (action === 'new-audiencia') openNewAudienciaModal();
      if (action === 'new-vencimiento') openNewVencimientoModal();
      if (action === 'done-audiencia') toggleAudienciaRealizada(audId, true);
      if (action === 'reopen-audiencia') toggleAudienciaRealizada(audId, false);
      if (action === 'edit-audiencia') openEditAgendaItemModal(audId);
      if (action === 'delete-audiencia') handleDeleteAudiencia(audId);
    });

    dom.audienciaForm.addEventListener('submit', handleAudienciaFormSubmit);

    dom.audienciaForm.querySelectorAll('input[name="audModalidad"]').forEach((radio) => {
      radio.addEventListener('change', updateAudienciaModalidadField);
    });

    // Modal de Vencimientos: cálculo automático de días hábiles + edición manual
    dom.vencInicioInput.addEventListener('change', recalculateVencimientoDate);
    dom.vencDiasInput.addEventListener('input', recalculateVencimientoDate);

    document.querySelectorAll('[data-quick-days]').forEach((chip) => {
      chip.addEventListener('click', () => {
        dom.vencDiasInput.value = chip.dataset.quickDays;
        recalculateVencimientoDate();
      });
    });

    dom.vencFechaFinalInput.addEventListener('change', () => {
      const autoDate = addBusinessDays(dom.vencInicioInput.value, dom.vencDiasInput.value);
      if (dom.vencFechaFinalInput.value && dom.vencFechaFinalInput.value !== autoDate) {
        dom.vencCalcHint.textContent = `Fecha ajustada manualmente (cálculo automático: ${formatAudienciaDateShort(autoDate)}).`;
      } else {
        dom.vencCalcHint.textContent = 'Calculada sumando días hábiles (sin sábados ni domingos). Podés ajustarla si hay feriados.';
      }
    });

    dom.vencimientoForm.addEventListener('submit', handleVencimientoFormSubmit);
    // Buscador instantáneo
    dom.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderAll();
    });

    dom.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      dom.searchInput.value = '';
      renderAll();
      dom.searchInput.focus();
    });

    // Radar Urgente (Enter o clic en Agregar)
    dom.urgentForm.addEventListener('submit', (e) => {
      e.preventDefault();
      addUrgentTask(dom.urgentInput.value);
    });

    // Delegación de eventos en Radar Urgente
    dom.urgentList.addEventListener('change', (e) => {
      const select = e.target.closest('select[data-action="move-urgent"]');
      if (!select || !select.value) return;
      moveUrgentToMateria(select.dataset.taskId, select.value);
    });

    dom.urgentList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, taskId } = btn.dataset;
      if (action === 'done-task') markTaskDone(taskId);
      if (action === 'edit-task') openEditTaskModal(taskId);
    });

    // Pestañas horizontales de Materias
    dom.materiasTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-action="select-materia"]');
      if (!tab) return;
      setActiveMateria(tab.dataset.materia);
    });

    // Delegación de eventos en Panel de Materia / Resultados globales
    dom.materiaPanel.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, taskId, materia } = btn.dataset;
      if (action === 'new-task') openNewTaskModal(materia);
      if (action === 'toggle-state') toggleTaskEstado(taskId);
      if (action === 'edit-task') openEditTaskModal(taskId);
      if (action === 'done-task') markTaskDone(taskId);
      if (action === 'clear-search') {
        state.searchQuery = '';
        dom.searchInput.value = '';
        renderAll();
      }
    });

    // Formulario de tarea
    dom.taskForm.addEventListener('submit', handleTaskFormSubmit);

    // Historial Completadas
    dom.openHistoryBtn.addEventListener('click', () => {
      renderHistoryList();
      openModal('historyModal');
    });

    dom.historySearchInput.addEventListener('input', (e) => {
      state.historySearch = e.target.value;
      renderHistoryList();
    });

    dom.historyFilterSelect.addEventListener('change', (e) => {
      state.historyFilter = e.target.value;
      renderHistoryList();
    });

    dom.historyList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, taskId } = btn.dataset;
      if (action === 'restore-task') restoreTaskFromHistory(taskId);
      if (action === 'delete-task') handlePermanentDelete(taskId);
    });

    // Respaldo JSON
    dom.openBackupBtn.addEventListener('click', () => {
      renderBackupStats();
      openModal('backupModal');
    });

    dom.exportJsonBtn.addEventListener('click', exportBackupJson);

    dom.triggerImportBtn.addEventListener('click', () => {
      dom.importJsonInput.click();
    });

    dom.importJsonInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleImportJsonFile(file);
    });

    // Estado Cloud y banner
    dom.cloudStatusBtn.addEventListener('click', () => {
      renderCloudModalDetails();
      openModal('cloudModal');
    });

    dom.alertConfigBtn.addEventListener('click', () => {
      renderCloudModalDetails();
      openModal('cloudModal');
    });

    dom.alertDismissBtn.addEventListener('click', hideAlertBanner);

    // Cierre genérico de modales (botones y clic fuera)
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Atajos de teclado útiles en escritorio
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        dom.searchInput.focus();
        dom.searchInput.select();
      }
    });

    // Detección de conectividad de red del navegador
    window.addEventListener('offline', () => {
      state.isOnline = false;
      if (state.mode === 'firestore') {
        setCloudStatus(
          'offline',
          'Sin conexión · Caché Firestore',
          'Se perdió la conexión a internet. Podés seguir trabajando y los cambios se sincronizarán automáticamente al volver.'
        );
        showAlertBanner(
          'Sin conexión a internet',
          'La aplicación sigue funcionando normalmente. Firestore sincronizará los cambios en cuanto vuelva la red.',
          false
        );
      }
    });

    window.addEventListener('online', () => {
      state.isOnline = true;
      if (state.mode === 'firestore') {
        hideAlertBanner();
        setCloudStatus(
          'connected',
          'Firestore conectado',
          'Conexión restablecida. Sincronización en tiempo real activa.'
        );
        showToast('Conexión a internet restablecida.', 'success');
      }
    });
  }

  /* ==========================================================================
     INICIO
     ========================================================================== */

  applySidebarState();
  updateNotificationButtonUI();
  bindEvents();
  initStorage();
})();
