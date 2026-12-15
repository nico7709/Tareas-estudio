/**
 * ============================================================================
 * CONFIGURACIÓN DE FIREBASE FIRESTORE
 * ============================================================================
 *
 * INSTRUCCIONES RÁPIDAS PARA CONECTAR TU PROPIA BASE EN LA NUBE:
 * 1. Ingresá a https://console.firebase.google.com/ y creá un proyecto (o abrí uno existente).
 * 2. En el menú izquierdo, entrá en "Compilación" -> "Firestore Database" -> "Crear base de datos".
 * 3. En "Configuración del proyecto" (ícono de engranaje) -> "Tus apps" -> elegí Web (</>).
 * 4. Copiá los valores del objeto `firebaseConfig` y pegalos abajo reemplazando los textos
 *    "TU_...". Guardá este archivo y recargá la aplicación.
 *
 * REGLAS DE SEGURIDAD SUGERIDAS EN FIRESTORE (pestaña "Reglas"):
 *   - Para pruebas iniciales rápidas (modo estudio interno):
 *       rules_version = '2';
 *       service cloud.firestore {
 *         match /databases/{database}/documents {
 *           match /tareas_juridicas/{docId} {
 *             allow read, write: if true;
 *           }
 *         }
 *       }
 *   - Para producción, se recomienda habilitar Firebase Authentication y restringir
 *     el acceso a usuarios autenticados del estudio (`if request.auth != null;`).
 *
 * NOTA: Mientras los valores sigan con placeholders ("TU_..."), la aplicación funcionará
 * automáticamente en "Modo Local" guardando en este navegador para que puedas probarla sin errores.
 */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDwMY3cyhArnd7s-9YET7aFd0yRnVu8aR8",
  authDomain: "gestor-de-tareas-4620b.firebaseapp.com",
  projectId: "gestor-de-tareas-4620b",
  storageBucket: "gestor-de-tareas-4620b.firebasestorage.app",
  messagingSenderId: "1004723819248",
  appId: "1:1004723819248:web:8f61ae1238b584af102835",
  measurementId: "G-ELMGPYCY3V"
};

/**
 * Nombre de la colección en Firestore donde se sincronizan todas las tareas
 * (urgentes, de materias e historial completadas).
 */
window.FIRESTORE_COLLECTION = "tareas_juridicas";
