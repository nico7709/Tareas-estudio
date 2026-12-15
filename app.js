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
    { id: 'administrativo', nombre: 'Administrativo' }
  ];

  const MATERIA_IDS = new Set(MATERIAS.map((m) => m.id));
  const MATERIA_MAP = Object.fromEntries(MATERIAS.map((m) => [m.id, m.nombre]));

  const LOCAL_STORAGE_KEY = 'gestor_tareas_estudio_juridico_v1';
  const ACTIVE_TAB_KEY = 'gestor_tareas_materia_activa';
  const COLLECTION_NAME = window.FIRESTORE_COLLECTION || 'tareas_juridicas';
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

  const state = {
    tasks: [],
    activeMateria: savedTab,
    searchQuery: '',
    historySearch: '',
    historyFilter: 'todas',
    mode: 'initializing', // 'firestore' | 'local'
    cloudStatus: 'local', // 'connected' | 'local' | 'offline' | 'error'
    cloudMessage: '',
    db: null,
    unsubscribe: null,
    isOnline: navigator.onLine
  };

  /* ==========================================================================
     REFERENCIAS AL DOM
     ========================================================================== */

  const dom = {
    cloudStatusBtn: document.getElementById('cloudStatusBtn'),
    cloudStatusLabel: document.getElementById('cloudStatusLabel'),
    searchInput: document.getElementById('searchInput'),
    searchCount: document.getElementById('searchCount'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    openHistoryBtn: document.getElementById('openHistoryBtn'),
    historyCountBadge: document.getElementById('historyCountBadge'),
    openBackupBtn: document.getElementById('openBackupBtn'),

    alertBanner: document.getElementById('alertBanner'),
    alertBannerTitle: document.getElementById('alertBannerTitle'),
    alertBannerMessage: document.getElementById('alertBannerMessage'),
    alertConfigBtn: document.getElementById('alertConfigBtn'),
    alertDismissBtn: document.getElementById('alertDismissBtn'),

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
    taskSubmitBtn: document.getElementById('taskSubmitBtn'),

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

  function generateId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `tarea_${Date.now()}_${rand}`;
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

  function initStorage() {
    const config = window.FIREBASE_CONFIG;
    const configReady = hasValidFirebaseConfig(config);
    const sdkReady = typeof window.firebase !== 'undefined' && typeof window.firebase.firestore === 'function';

    if (!configReady) {
      state.mode = 'local';
      state.tasks = loadLocalTasks();
      setCloudStatus(
        'local',
        'Modo local · Configurar Firestore',
        'Aún no se ingresaron credenciales reales en firebase-config.js. Estás trabajando en modo local (guardado en este navegador) con datos iniciales de ejemplo.'
      );
      renderAll();
      return;
    }

    if (!sdkReady) {
      state.mode = 'local';
      state.tasks = loadLocalTasks();
      setCloudStatus(
        'offline',
        'Sin SDK de Firebase · Modo local',
        'No se pudo cargar el SDK de Firebase desde internet. Revisá tu conexión y recargá la página.'
      );
      showAlertBanner(
        'Sin conexión con los servidores de Firebase',
        'Se activó el respaldo local temporal para que puedas seguir viendo tus tareas.',
        false
      );
      renderAll();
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
        `Conectando con el proyecto "${config.projectId}" (colección "${COLLECTION_NAME}").`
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
            hideAlertBanner();
            setCloudStatus(
              'connected',
              'Firestore conectado',
              `Sincronización en tiempo real activa con el proyecto "${config.projectId}" (colección "${COLLECTION_NAME}").`
            );
          }

          renderAll();
        },
        (error) => {
          console.error('Error en suscripción Firestore:', error);
          const friendly = explainFirestoreError(error);
          setCloudStatus('error', 'Error de Firestore', `${friendly.title}: ${friendly.message}`);
          showAlertBanner(friendly.title, friendly.message, true);
        }
      );
    } catch (error) {
      console.error('Error inicializando Firebase:', error);
      const friendly = explainFirestoreError(error);
      state.mode = 'local';
      state.tasks = loadLocalTasks();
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
     RESPALDO JSON (EXPORTAR / IMPORTAR)
     ========================================================================== */

  function exportBackupJson() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const filename = `respaldo-estudio-juridico-${stamp}.json`;

    const payload = {
      app: 'gestor-tareas-estudio-juridico',
      version: 1,
      exportedAt: now.toISOString(),
      totalTareas: state.tasks.length,
      tareas: state.tasks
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

    showToast(`Respaldo exportado (${state.tasks.length} tareas).`, 'success');
  }

  async function handleImportJsonFile(file) {
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.tareas) ? parsed.tareas : null);

      if (!rawList) {
        showToast('El archivo JSON no tiene un formato de respaldo válido.', 'error');
        return;
      }

      const validTasks = rawList.map(sanitizeTask).filter(Boolean);
      if (validTasks.length === 0) {
        showToast('El archivo seleccionado no contiene tareas válidas para importar.', 'warning');
        return;
      }

      await importTasksBulk(validTasks);
      const destino = state.mode === 'firestore' ? 'Firestore' : 'el almacenamiento local';
      showToast(`Se importaron ${validTasks.length} tareas en ${destino}.`, 'success');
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

  function renderAll() {
    renderHeaderMeta();
    renderRadar();
    renderMateriasTabs();
    renderMateriaPanel();
    renderBackupStats();
    if (!dom.historyModal.classList.contains('hidden')) {
      renderHistoryList();
    }
  }

  function renderHeaderMeta() {
    const completedCount = state.tasks.filter((t) => t.completada).length;
    dom.historyCountBadge.textContent = String(completedCount);

    const hasQuery = state.searchQuery.trim().length > 0;
    dom.clearSearchBtn.classList.toggle('hidden', !hasQuery);

    if (hasQuery) {
      const activeMatches = state.tasks.filter((t) => !t.completada && matchesSearch(t, state.searchQuery)).length;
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
        .sort((a, b) => b.createdAt - a.createdAt);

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
      .sort((a, b) => b.createdAt - a.createdAt);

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
      <article class="task-card ${staleCardClass}" data-task-id="${escapeHtml(task.id)}">
        <div class="task-card-top">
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
    dom.backupStatsText.textContent = `${state.tasks.length} registros totales (${active} activas · ${completed} completadas)`;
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
    dom.taskSubmitBtn.textContent = 'Crear tarea';

    const radio = dom.taskForm.querySelector('input[name="taskEstado"][value="pendiente"]');
    if (radio) radio.checked = true;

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
    } else {
      dom.taskAccionInput.required = true;
      dom.taskAccionGroup.classList.remove('hidden');
      dom.taskEstadoGroup.classList.remove('hidden');
      const radio = dom.taskForm.querySelector(`input[name="taskEstado"][value="${task.estado}"]`);
      if (radio) radio.checked = true;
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
        await updateTaskFields(id, { caratula, accion, estado });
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

  /* ==========================================================================
     EVENTOS Y ATAJOS
     ========================================================================== */

  function bindEvents() {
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

  bindEvents();
  initStorage();
})();
