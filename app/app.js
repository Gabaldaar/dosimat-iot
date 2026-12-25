import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup, updateProfile, signInAnonymously, deleteUser } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, onSnapshot, collection, addDoc, deleteDoc, getDocs, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

window.onerror = function (msg, url, lineNo, columnNo, error) {
    const errorMsg = `Error: ${msg}\nLínea: ${lineNo}\nArchivo: ${url}`;
    console.error(errorMsg);
    alert(errorMsg);
    return false;
};

window.addEventListener("unhandledrejection", function (event) {
    alert("Unhandled Promise Rejection: " + event.reason);
});

// === CONFIGURACIÓN Y INICIALIZACIÓN DE FIREBASE ===
const firebaseConfig = {
    apiKey: "AIzaSyDrfjhqsAdkDbQFCXqzns6UF7JByccg5vw",
    authDomain: "dosimat-iot-v2.firebaseapp.com",
    projectId: "dosimat-iot-v2",
    storageBucket: "dosimat-iot-v2.firebasestorage.app",
    messagingSenderId: "877312821470",
    appId: "1:877312821470:web:9c36c73a0efa745344da4f"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// === CONEXIÓN A BASE DE DATOS DE DOSIMAT PRO (SISTEMA DE REPOSICIÓN) ===
const proFirebaseConfig = {
    apiKey: "AIzaSyAHX9U6coUWgM_1vMpvlzDJ05hTu3CCo6s",
    authDomain: "studio-8013388458-8013f.firebaseapp.com",
    projectId: "studio-8013388458-8013f",
    messagingSenderId: "711462197972",
    appId: "1:711462197972:web:d190a572e8561b3004f941"
};
let proApp = null;
let proAuth = null;
let proDb = null;
try {
    proApp = initializeApp(proFirebaseConfig, "dosimatProApp");
    proAuth = getAuth(proApp);
    proDb = getFirestore(proApp);
} catch (e) {
    console.error("Error inicializando DosimatPro App:", e);
}

// === ESTADO GLOBAL DE LA APLICACIÓN ===
var currentUser = null;
var currentMac = null;
var modoConexion = "OFFLINE";
var mqttClient = null;
var globalEstadoDosificador = "IDLE";
var globalModoCiclo = "AUTO";
var globalRefuerzo = 0;
var globalDosisAnuladas = 0;
var globalTempComp = false;
var globalTempOffset = 0.0;
var globalRawTemp = null;
var globalUltRefTs = 0;
var currentDosisSec = 0;
var expectedPhaseEndTs = 0;
var lastTelemetryReceivedTs = 0;
var nubeHandshakeTimeout = null;
var globalTemp = null;
var globalTodayMaxTemp = null;
var lastWeatherBoostSentTs = 0;
var lastHwTempCompDisableTs = 0;
var globalWifiSSID = "";
var lastConfigData = null;
var lastProgramasData = null;
var unsavedChanges = false;
var unsavedProgramasChanges = false;
var isTechRemoteActive = false;
var isCurrentMacShared = false;
var currentMacOwnerEmail = "";

var globalModelo = "CB";
var globalBombaOn = 0;
var globalPinTecnico = localStorage.getItem("dosimat_pin_tecnico") || "2468";
var lastRefuerzoUserToggleTs = 0;
const cachedUserRole = localStorage.getItem("dosimat_user_role");
var userEsTecnicoOAdmin = (cachedUserRole === "super_admin" || cachedUserRole === "tecnico");
var globalUltWarn = "";

function renderModeloUI() {
    const isSCB = (globalModelo === "SCB");

    // 0. Encabezado de la app
    const lblHeaderTitle = document.getElementById('lblHeaderTitle');
    if (lblHeaderTitle) {
        lblHeaderTitle.innerText = `Dosimat IoT ${globalModelo || 'CB'}`;
    }

    // 1. Dashboard: Tarjeta Bomba
    const lblBomba = document.getElementById('lblBomba');
    const panelBomba = document.getElementById('panelBomba');
    const iconBomba = document.getElementById('iconBomba');
    if (isSCB) {
        const isBombaOn = (globalBombaOn === 1);
        if (lblBomba) lblBomba.innerText = isBombaOn ? "Encendida" : "Apagada";
        if (panelBomba) {
            if (isBombaOn) {
                panelBomba.classList.add('active-on');
                if (iconBomba) {
                    iconBomba.style.color = "var(--success)";
                    iconBomba.classList.add('anim-fan');
                }
            } else {
                panelBomba.classList.remove('active-on');
                if (iconBomba) {
                    iconBomba.style.color = "var(--text-muted)";
                    iconBomba.classList.remove('anim-fan');
                }
            }
        }
    }

    // 2. Pestaña Programar
    const lblTitulo = document.getElementById('lblTituloCronograma');
    const lblSubtitulo = document.getElementById('lblSubtituloCronograma');
    if (lblTitulo) lblTitulo.innerText = isSCB ? "Cronograma de Dosificación" : "Cronograma de Filtrado";
    if (lblSubtitulo) {
        lblSubtitulo.innerText = isSCB
            ? "Configura hasta 10 horarios de dosificación. Recuerda que debes programar la bomba de filtrado para que esté funcionando durante estos horarios."
            : "Configura hasta 10 horarios diarios de filtrado y dosificación.";
    }

    // Ocultar/Mostrar casillas 'Dosificar Cloro' en filas de cronograma
    document.querySelectorAll('#cronogramaContainer .checkbox-field').forEach(el => {
        if (isSCB) {
            el.style.display = 'none';
            const chk = el.querySelector('.inp-dosis');
            if (chk) chk.checked = true;
        } else {
            el.style.display = 'flex';
        }
    });

    // 3. Texto del Modal de Ayuda
    if (isSCB) {
        HELP_TOPICS["cronograma-filtrado"] = {
            title: "Programación de Dosificación",
            text: "Configura hasta 10 horarios de Dosificación independientes. Puedes seleccionar Horario y días de la semana en que se dosificará cloro. Se recomienda establecer las dosis en horarios nocturnos. Recuerda siempre que la bomba debe estar filtrando en los horarios de dosificación.\n\nPrograma Automático: establece 1 horario estándar de dosificación."
        };
    } else {
        HELP_TOPICS["cronograma-filtrado"] = {
            title: "Programación de Cronogramas",
            text: "Configurá hasta 10 horarios de Filtrado/Dosificación independientes.\n" +
                "Podés seleccionar **Horario**, **Días de la semana** en que se repetirá el ciclo y si en ese horario debe dosificar cloro o no.\n" +
                "Se recomienda establecer las dosis en horarios nocturnos.\n" +
                "**Programa Automático:** establece 3 horarios estándar de filtrado, uno de ellos con dosificación."
        };
    }

    // 4. Actualización del Selector de Modelo en Ajustes
    actualizarModeloControlPermisos();

    // 5. Información del Equipo en Solapa Ayuda
    const lblModeloInfo = document.getElementById('lblModeloInfo');
    if (lblModeloInfo) {
        if (isSCB) {
            lblModeloInfo.innerText = "Dosimat_IoT SCB (Sin Control de Bomba)";
            lblModeloInfo.style.color = "var(--warning)";
        } else {
            lblModeloInfo.innerText = "Dosimat_IoT CB (Con Control de Bomba)";
            lblModeloInfo.style.color = "var(--accent)";
        }
    }
}

async function updateEquipoInfoAyuda(mac) {
    const lblPropietarioInfo = document.getElementById('lblPropietarioInfo');
    const lblMac = document.getElementById('lblMac');
    const targetMac = mac || currentMac;
    if (lblMac) lblMac.innerText = targetMac || "-";
    if (!lblPropietarioInfo) return;

    if (!targetMac) {
        lblPropietarioInfo.innerText = "-";
        return;
    }

    lblPropietarioInfo.innerText = "Consultando...";

    try {
        // 1. Si es equipo compartido con titular conocido
        if (isCurrentMacShared && currentMacOwnerEmail) {
            lblPropietarioInfo.innerText = currentMacOwnerEmail;
            return;
        }

        // 2. Si el usuario logueado es el dueño
        if (currentUser && !currentUser.isAnonymous && currentUser.email) {
            const uDoc = await getDoc(doc(db, "usuarios", currentUser.uid));
            if (uDoc.exists()) {
                const udata = uDoc.data();
                if (udata.id_equipo === targetMac || (udata.equipos && udata.equipos.includes(targetMac))) {
                    const ownerStr = (udata.nombre && udata.nombre !== udata.email) ? `${udata.nombre} (${udata.email})` : udata.email;
                    lblPropietarioInfo.innerText = ownerStr;
                    return;
                }
            }
        }

        // 3. Buscar en la colección usuarios quién tiene este equipo en su array "equipos"
        const q = query(collection(db, "usuarios"), where("equipos", "array-contains", targetMac));
        const snap = await getDocs(q);
        if (!snap.empty) {
            const udata = snap.docs[0].data();
            const ownerStr = (udata.nombre && udata.nombre !== udata.email) ? `${udata.nombre} (${udata.email})` : (udata.email || "Usuario registrado");
            lblPropietarioInfo.innerText = ownerStr;
            return;
        }

        // 4. Buscar en subcolección equipos_asignados
        const allUsers = await getDocs(collection(db, "usuarios"));
        for (const uDoc of allUsers.docs) {
            try {
                const asigSnap = await getDoc(doc(db, "usuarios", uDoc.id, "equipos_asignados", targetMac));
                if (asigSnap.exists() && asigSnap.data().activo !== false) {
                    const udata = uDoc.data();
                    const ownerStr = (udata.nombre && udata.nombre !== udata.email) ? `${udata.nombre} (${udata.email})` : (udata.email || "Usuario registrado");
                    lblPropietarioInfo.innerText = ownerStr;
                    return;
                }
            } catch (eSub) {}
        }

        // 5. Fallback en doc root de equipos
        const eqDoc = await getDoc(doc(db, "equipos", targetMac));
        if (eqDoc.exists() && eqDoc.data().owner_email) {
            lblPropietarioInfo.innerText = eqDoc.data().owner_email;
            return;
        }

        lblPropietarioInfo.innerText = "No asignado / Sin titular";
    } catch (e) {
        console.warn("Aviso al consultar propietario del equipo:", e);
        lblPropietarioInfo.innerText = "No disponible";
    }
}

function actualizarModeloControlPermisos() {
    const sel = document.getElementById('selModeloEquipo');
    const btn = document.getElementById('btnGuardarModelo');
    const lockArea = document.getElementById('divModeloLockArea');

    if (sel) {
        // Solo actualizar el selector si el usuario no lo está manipulando actualmente
        if (document.activeElement !== sel && !sel.dataset.userModified) {
            sel.value = globalModelo || "CB";
        }

        if (userEsTecnicoOAdmin) {
            sel.disabled = false;
            if (btn) btn.style.display = 'inline-block';
            if (lockArea) lockArea.style.display = 'none';
        } else {
            sel.disabled = true;
            if (btn) btn.style.display = 'none';
            if (lockArea) lockArea.style.display = 'flex';
        }
    }
}

var globalSoporteWsp = "5491153074195";
var globalSoporteMail = "soporte@dosimat.com";

var pendingCronogramaTimeoutId = null;
var unsubscribeFirestore = null;
var unsubscribeConfig = null;
var unsubscribeProgramas = null;
var unsubscribeSoporte = null;
var unsubscribeLogs = null;

const LED_PATRONES = {
    'En_espera_wifi': [[1, 200], [0, 4000]],
    'En_espera_ble': [[1, 200], [0, 2000]],
    'inactivo_refuerzo': [[1, 200], [0, 200], [1, 200], [0, 4000]],
    'dosificando': [[1, 1000], [0, 1000]],
    'dosificando_refuerzo': [[1, 4000], [0, 200]],
    'solo_bomba': [[1, 500], [0, 500]],
    'mantenimiento': [[1, 200], [0, 200]]
};

var ledTimerId = null;
var currentLedPattern = null;
var ledStepIndex = 0;

function actualizarLedVirtual() {
    const ledEl = document.getElementById('panelLed');
    if (!ledEl) return;

    if (modoConexion === "OFFLINE") {
        if (ledTimerId) {
            clearTimeout(ledTimerId);
            ledTimerId = null;
        }
        currentLedPattern = 'off';
        ledEl.classList.remove('on');
        ledEl.classList.add('off');
        return;
    }

    const state = globalEstadoDosificador;
    const refuerzo_activo = (globalRefuerzo === 1 || globalRefuerzo === true);

    let patronSel = 'En_espera_ble';

    if (state === "PAUSA" || state === "ANTI" || state === "RESET") {
        patronSel = 'mantenimiento';
    } else if (state.startsWith("FILTRO")) {
        patronSel = 'solo_bomba';
    } else if (state === "DOSIS") {
        patronSel = refuerzo_activo ? 'dosificando_refuerzo' : 'dosificando';
    } else if (state === "IDLE") {
        if (refuerzo_activo) {
            patronSel = 'inactivo_refuerzo';
        } else {
            patronSel = (modoConexion === "NUBE") ? 'En_espera_wifi' : 'En_espera_ble';
        }
    }

    if (currentLedPattern === patronSel && ledTimerId !== null) {
        return;
    }

    if (ledTimerId) {
        clearTimeout(ledTimerId);
        ledTimerId = null;
    }

    currentLedPattern = patronSel;
    const pattern = LED_PATRONES[patronSel] || LED_PATRONES['En_espera_ble'];
    ledStepIndex = 0;

    function runLedStep() {
        const step = pattern[ledStepIndex];
        const val = step[0];
        const dur = step[1];

        if (val === 1) {
            ledEl.classList.remove('off');
            ledEl.classList.add('on');
        } else {
            ledEl.classList.remove('on');
            ledEl.classList.add('off');
        }

        ledStepIndex = (ledStepIndex + 1) % pattern.length;
        ledTimerId = setTimeout(runLedStep, dur);
    }

    runLedStep();
}

function updatePanelEstadoBadges() {
    const badgeTemp = document.getElementById('badgeEstadoTempComp');
    const badgeClima = document.getElementById('badgeEstadoClima');
    const chkWeather = document.getElementById('chkWeatherAlerts');

    if (badgeTemp) {
        badgeTemp.style.display = (globalTempComp === true || globalTempComp === 1) ? 'inline-block' : 'none';
    }
    if (badgeClima) {
        const isWeatherActive = chkWeather ? chkWeather.checked : (localStorage.getItem("dosimat_weather_alerts") !== "false");
        badgeClima.style.display = isWeatherActive ? 'inline-block' : 'none';
    }
}

// === DICCIONARIO DE AYUDA (BOTONES HELP) ===
const HELP_TOPICS = {
    "indice-termico": {
        title: "Índice Térmico (5 días)",
        text: "Es el promedio de las temperaturas máximas de **5 días**: los últimos 2 días, hoy y los próximos 2 días, obtenido del pronóstico local. Debajo se muestra la máxima estimada de hoy.\n\n" +
            "**¿Para qué lo usa la app?**\n" +
            "• **Evitar falsas alertas:** suaviza picos aislados de un solo día de calor.\n" +
            "• **Recomendaciones:** te avisa cuando el calor es sostenido (desde 27°C) para que consideres activar el Refuerzo.\n" +
            "• **Refuerzo automático:** si activás **Compensación de Temperatura** en Ajustes, la app programa una doble dosis al conectarse:\n" +
            "  — **Entre 29°C y 32°C:** cada 4 días.\n" +
            "  — **Mayor a 32°C:** cada 3 días."
    },
    "temporadas": {
        title: "Temporadas (Alta y Baja)",
        text: "Indica en qué período estacional se encuentra el equipo según las fechas configuradas en **Ajustes**.\n\n" +
            "• **Temporada Alta:** aplica el **100%** de la duración de dosis configurada (ideal para verano o mayor uso de la piscina).\n" +
            "• **Temporada Baja:** aplica solo el **porcentaje de ajuste** definido en Ajustes (recomendado: 50%), reduciendo automáticamente el consumo de cloro en épocas más frescas.\n\n" +
            "El cambio entre temporadas es automático según el calendario. Podés modificar las fechas y el porcentaje cuando quieras desde la pestaña **Ajustes**."
    },
    "compensacion-temperatura": {
        title: "Compensación por Índice Térmico",
        text: "La app calcula el Índice Térmico promediando la temperatura máxima de los últimos 2 días, hoy y los próximos 2 días según el pronóstico local, evitando errores por picos de un solo día.\n\n" +
            "Si esta opción está activa, al conectarse al equipo se programará un refuerzo automático (doble dosis):\n" +
            "• **Entre 29°C y 32°C:** cada 4 días.\n" +
            "• **Mayor a 32°C:** cada 3 días."
    },
    "soporte-tecnico": {
        title: "Soporte Técnico",
        text: "Utiliza los botones para comunicarte directamente con el servicio de atención oficial de Dosimat vía WhatsApp o correo electrónico."
    },
    "info-equipo": {
        title: "Información del Equipo",
        text: "Muestra el identificador único (MAC) de tu equipo Dosimat IoT, la hora sincronizada del reloj interno y la temperatura interna del módulo RTC (solo como referencia térmica del hardware, no se usa para calcular dosis). Este identificador puede ser solicitado por el servicio técnico para un chequeo remoto del equipo.\n" +
            "**Restablecer Valores de Fábrica:** vuelve el equipo a su estado original de fábrica. Utilizá este comando sólo si estás muy seguro/a. No se puede deshacer." 
            
    },
    "panel-estado": {
        title: "Panel Principal y LED",
        text: "Monitorea el estado actual del dosificador, bomba activa y temperatura. Permite iniciar dosis manuales, activar refuerzo y pausar el equipo.\n\n" +
            "**PATRONES DEL LED:**\n" +
            "• **Destello breve c/ 4s:** En espera del próximo evento\n" +
            "• **Destello breve c/ 2s:** En espera de Bluetooth\n" +
            "• **Doble destello c/ 4s:** En Espera con Refuerzo programado\n" +
            "• **Parpadeo lento (1s):** Dosificando cloro\n" +
            "• **Encendido casi fijo (apaga breve):** Dosificando con Refuerzo\n" +
            "• **Parpadeo intermedio (0.5s):** Solo bomba (Filtrando sin cloro)\n" +
            "• **Parpadeo rápido (0.2s):** Mantenimiento / Pausa"
    },
    "cronograma-filtrado": {
        title: "Programación de Cronogramas",
        text: "Configurá hasta 10 horarios de Filtrado/Dosificación independientes.\n" +
            "Podés seleccionar **Horario**, **Días de la semana** en que se repetirá el ciclo y si en ese horario debe dosificar cloro o no.\n" +
            "Se recomienda establecer las dosis en horarios nocturnos.\n" +
            "**Programa Automático:** establece 3 horarios estándar de filtrado, uno de ellos con dosificación."
    },
    "tiempos-dosificador": {
        title: "Ajustes de Parámetros",
        text: "Modifica los tiempos del Dosificador de cloro:\n\n" +
            "• **Tiempo de Espera:** filtrado previo a la dosificación, para estabilizar el caudal de agua.\n" +
            "• **Duración de Dosis:** tiempo durante el cual se dosificará cloro. Se verá afectado por el Refuerzo y el Ajuste estacional.\n" +
            "• **Ajuste por Temporada:** especifica qué porcentaje de la dosis, definida en Duración, se colocará durante la temporada baja.(Recomendado: 50%)\n" +
            "• **Inicio/Fin de Temporada Alta:** define el intervalo de fechas en las que se aplicará la dosis sin ajuste estacional."
    },
    "vinculo-ble": {
        title: "Vínculo Bluetooth (BLE)",
        text: "Permite conectar el celular directamente al dosificador por Bluetooth sin necesidad de internet, ideal para la configuración inicial o piscinas donde no llega señal WiFi.\n\n" +
            "• **Android y PC/Mac:** Conexión directa desde Google Chrome o Edge.\n" +
            "• **iPhone / iPad:** Apple bloquea el Bluetooth en Safari, Chrome y accesos de inicio. Para operar por Bluetooth debes **abrir siempre la app desde el navegador Bluefy** (guárdala en Favoritos de Bluefy para ingresar en 1 toque)."
    },
    "wifi-local": {
        title: "Configuración WiFi (2.4 GHz)",
        text: "Asigna la red WiFi local (SSID y Contraseña) a la que se conectará el dosificador para poder ser controlado de forma remota desde cualquier lugar. El dosificador solo funciona con redes de 2.4 GHz."
    },
    "guia-conexion": {
        title: "Guía de Conexión y Puesta en Marcha",
        text: "Sigue estos sencillos pasos para vincular y poner en marcha tu dosificador:\n\n" +
            "1️⃣ **Crear tu Cuenta:**\n" +
            "Ingresá a la app, Crear Cuenta y registrate con tu Correo (o Google) y una Contraseña para que tu equipo quede asociado a tu cuenta.\n\n" +
            "2️⃣ **Vincular por Bluetooth (BLE):**\n" +
            "Iniciá Sesión con esos mismos datos y andá a **Ajustes** > **Vinculación Bluetooth** y presioná *Buscar Dosificador por Bluetooth*.\n" +
            "*(En iPhone / iPad: abrí siempre esta web desde la app gratuita **Bluefy** para habilitar Bluetooth)*.\n\n" +
            "3️⃣ **Registrar Red WiFi (Opcional):**\n" +
            "En la tarjeta **Conectividad WiFi local**, ingresá el Nombre (SSID) y Contraseña de tu red de 2.4 GHz y presioná **Registrar Red WiFi**. El equipo se reiniciará y podrás controlarlo desde cualquier lugar por Internet.\n\n" +
            "4️⃣ **Uso exclusivo por Bluetooth (sin WiFi):**\n" +
            "Si no disponés de señal WiFi en la piscina, simplemente abrí la app cuando quieras y conectate por Bluetooth para monitorear o dosificar (en iPhone siempre desde Bluefy)."
    },
    "guia-tecnico": {
        title: "Guía de Operaciones Técnicas",
        text: "🛠️ **MANUAL RÁPIDO PARA TÉCNICOS E INSTALADORES**\n\n" +
            "1️⃣ **CÓMO CONECTARSE A UN EQUIPO:**\n" +
            "• **Remoto (WiFi / Nube):** En este Portal Técnico, buscá el equipo en la lista y pulsá **Conectar**, o escribí la MAC y pulsá **Conectar**.\n" +
            "• **Local (Bluetooth / BLE):** Útil en equipos nuevos de fábrica. Andá a **Ajustes** > **Vinculación Bluetooth** y presioná **Buscar Dosificador por Bluetooth**.\n" +
            "*(En iPhone/iPad usar siempre la app gratuita Bluefy para habilitar Bluetooth)*.\n\n" +
            "2️⃣ **INSTALACIÓN WIFI Y ASIGNACIÓN AL CLIENTE (Puesta en Marcha):**\n" +
            "• Conectate al dosificador por Bluetooth (BLE) desde Ajustes.\n" +
            "• En **Conectividad WiFi local**, ingresá el Nombre (SSID) y Contraseña del WiFi del cliente (red 2.4 GHz).\n" +
            "• En el campo **📧 Email del Cliente / Titular**, escribí el correo con el que el cliente usará la app.\n" +
            "• Presioná **Registrar Red WiFi**. El equipo se conectará a Internet y quedará preasignado a ese correo.\n" +
            "• **¡Listo!** Cuando el cliente descargue la app e ingrese con ese correo (o mediante 'Continuar con Google'), su dosificador se le vinculará automáticamente por Nube sin necesidad de Bluetooth.\n\n" +
            "3️⃣ **GESTIÓN DE TITULARES DESDE EL PORTAL TÉCNICO:**\n" +
            "• En la tabla de equipos de este panel, pulsá el botón **✏️ Titular** junto al correo de cualquier equipo.\n" +
            "• Podés asignar un cliente por primera vez, corregir errores de tipeo en el email o reasignar el titular en caso de cambio de dueño.\n\n" +
            "4️⃣ **CÓMO MODIFICAR EL MODELO DE EQUIPO (CB / SCB):**\n" +
            "• Desde la lista de este portal, tocá el botón **CB ✏️** o **SCB ✏️** para cambiar el modelo de forma remota.\n" +
            "• O conectate al equipo y cambialo desde **Ajustes** > **Modelo de Equipo** (usando el PIN maestro si está bloqueado)."
    },
    "bidon-calculadora": {
        title: "Nivel de Cloro y Autonomía",
        text: "🛢️ **ESTIMADOR DE NIVEL DE BIDÓN Y AUTONOMÍA:**\n\n" +
            "• Muestra el nivel de cloro restante y los días de autonomía estimados según tu cronograma activo y los registros del equipo.\n\n" +
            "• **Registrar Recarga:** Permite registrar los bidones repuestos y la fecha de reposición (reiniciando el contador del equipo).\n\n" +
            "• **Ajustar Nivel:** Permite configurar la cantidad total de bidones instalados (27L c/u), corregir el nivel actual y definir los umbrales de alerta de nivel bajo."
    },
    "calculadora-piscina": {
        title: "Calculadora de Piscina y Dosis",
        text: "Configurá cuánto Cloro querés colocar en cada dosis (Para Verano) o dejá el valor sugerido según el volumen de tu pileta.\n" +
            "Utilizá la **dosis de Agua** para calibrar tu dosificador.\n" +
            "Podés encontrar las instrucciones en la sección **Ayuda**."
    },
    "ubicacion-clima": {
        title: "Ubicación y Clima Local",
        text: "Configura la ubicación geográfica de tu equipo por GPS o búsqueda manual para consultar el pronóstico del tiempo y recibir sugerencias inteligentes de refuerzo de cloro, ante olas de calor o lluvias intensas."
    },
    "notificaciones-push": {
        title: "Notificaciones Push y Alertas",
        text: "Recibe avisos inmediatos en tu celular (con sonido y vibración) o en tu navegador web cada vez que el dosificador trabaje o surja una alerta.\n\n" +
            "• **Servicio ntfy:** Es un servicio gratuito, libre y sin registro previo. Solo necesitas instalar la app **ntfy** (Android / iOS) o abrir el enlace del canal en tu navegador.\n\n" +
            "• **Eventos Configurables:** Puedes elegir recibir avisos de inicio y fin de dosis, advertencias de bomba apagada, nivel bajo de bidón, recordatorio diario si el equipo está en pausa o sugerencias meteorológicas."
    },
    "portal-reposicion": {
        title: "Sistema de Reposición",
        text: "🚚 **SISTEMA DE REPOSICIÓN DE CLORO A DOMICILIO:**\n\n" +
            "• Consulta las próximas fechas de entrega programadas en las hojas de ruta de Dosimat.\n" +
            "• Permite solicitar bidones de **Cloro (27L)** y **Ácido (10L)** directamente al sistema.\n" +
            "• Permite consultar tu estado de cuenta y cancelar pedidos pendientes."
    },
    "cuentas-compartidas": {
        title: "Cuentas Compartidas",
        text: "👥 **GESTIÓN DE CUENTAS COMPARTIDAS:**\n\n" +
            "• Permite autorizar a otras personas para que controlen este equipo desde su propio usuario de la app.\n\n" +
            "• **Control Operativo:** Las personas autorizadas pueden ver el estado del dosificador, activar dosis manuales, refuerzo y controlar la bomba.\n\n" +
            "• **Seguridad del Titular:** Las cuentas compartidas **no pueden modificar la titularidad ni eliminar el equipo**.\n\n" +
            "• **Revocación Inmediata:** Como titular, podés dar de baja a cualquier cuenta autorizada en cualquier momento presionando **Dar de baja**."
    }
};

function initHelpButtons() {
    document.querySelectorAll('.btn-help').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const topic = btn.dataset.help;
            if (HELP_TOPICS[topic]) {
                customAlert(HELP_TOPICS[topic].text, HELP_TOPICS[topic].title);
            } else {
                customAlert(
                        "Seleccioná aquí el hardware de tu equipo.\n\n"+
                        "**Modelo Dosimat_IoT SCB:**\n"+
                        "Equipo sin control de la bomba de filtrado.\n\n"+
                        "**Modelo Dosimat_IoT CB:**\n"+
                        "Equipo con control de la bomba de filtrado.\n\n"+
                        "Este ajuste sólo está disponible para personal técnico.",
                        "Ayuda"
                );
            }
        };
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const btnToggleTheme = document.getElementById('btnToggleTheme');
    if (btnToggleTheme) {
        if (localStorage.getItem('theme') === 'dark') {
            document.body.classList.add('dark-mode');
            btnToggleTheme.innerHTML = '<span class="material-symbols-outlined">light_mode</span>';
        }
        btnToggleTheme.addEventListener('click', () => {
            document.body.classList.toggle('dark-mode');
            if (document.body.classList.contains('dark-mode')) {
                localStorage.setItem('theme', 'dark');
                btnToggleTheme.innerHTML = '<span class="material-symbols-outlined">light_mode</span>';
            } else {
                localStorage.setItem('theme', 'light');
                btnToggleTheme.innerHTML = '<span class="material-symbols-outlined">dark_mode</span>';
            }
        });
    }

    initHelpButtons();
    initPasswordToggles();
});

function initPasswordToggles() {
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-toggle-pass');
        if (!btn) return;
        const wrapper = btn.closest('.pass-wrapper');
        const input = wrapper ? wrapper.querySelector('input') : (btn.previousElementSibling || btn.nextElementSibling);
        if (input) {
            if (input.type === 'password') {
                input.type = 'text';
                btn.innerText = 'visibility_off';
            } else {
                input.type = 'password';
                btn.innerText = 'visibility';
            }
        }
    });
}

// === LISTENERS DE CONTACTOS DE SOPORTE GLOBAL ===
function listenSupportContacts() {
    if (unsubscribeSoporte) unsubscribeSoporte();
    const docRef = doc(db, "configuracion_global", "contactos_soporte");
    unsubscribeSoporte = onSnapshot(docRef, (docSnap) => {
        if (docSnap.exists()) {
            const data = docSnap.data();
            if (data.whatsapp) globalSoporteWsp = data.whatsapp;
            if (data.email) globalSoporteMail = data.email;

            const inpWsp = document.getElementById('inpConfigWsp');
            const inpMail = document.getElementById('inpConfigMail');
            if (inpWsp) inpWsp.value = globalSoporteWsp;
            if (inpMail) inpMail.value = globalSoporteMail;
        }
    }, (err) => {
        console.warn("Snapshot contactos_soporte:", err.message);
    });
}

// === POPULAR DROPDOWNS DE FECHAS DE TEMPORADA ===
function initSeasonDropdowns() {
    const vDia = document.getElementById('selectFVeranoDia');
    const vMes = document.getElementById('selectFVeranoMes');
    const iDia = document.getElementById('selectFInviernoDia');
    const iMes = document.getElementById('selectFInviernoMes');

    if (!vDia || !vMes || !iDia || !iMes) return;
    if (vDia.children.length > 0) return;

    const meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

    for (let d = 1; d <= 31; d++) {
        const val = String(d).padStart(2, '0');
        vDia.add(new Option(val, val));
        iDia.add(new Option(val, val));
    }

    meses.forEach((m, idx) => {
        const val = String(idx + 1).padStart(2, '0');
        vMes.add(new Option(m, val));
        iMes.add(new Option(m, val));
    });

    vDia.value = "01";
    vMes.value = "12";
    iDia.value = "31";
    iMes.value = "03";
}

document.addEventListener('DOMContentLoaded', initSeasonDropdowns);
initSeasonDropdowns();

// === RELOJ DINÁMICO DE ENCABEZADO (24H) ===
setInterval(() => {
    const lbl = document.getElementById('lblHeaderTime');
    if (lbl) {
        const now = new Date();
        lbl.innerText = now.toLocaleTimeString('es-AR', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
}, 1000);

// === NOTIFICACIONES TOAST Y DIÁLOGOS MODALES ===
function showToast(msg, isWarning = false) {
    let container = document.getElementById('toastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const t = document.createElement('div');
    t.className = `toast ${isWarning ? 'warning' : 'success'}`;
    t.innerText = msg;
    container.appendChild(t);

    setTimeout(() => {
        if (t.parentNode) t.remove();
    }, 4000);
}

function formatModalMessage(text) {
    if (!text) return "";
    let str = String(text);
    if (str.includes("<") && str.includes(">")) {
        return str.replace(/\n/g, "<br>");
    }
    return escapeHtml(str)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');
}

function customConfirm(message, title = "Confirmar acción", confirmText = "Confirmar", cancelText = "Cancelar") {
    return new Promise((resolve) => {
        const modal = document.getElementById('customModal');
        const btnConfirm = document.getElementById('btnModalConfirm');
        const btnCancel = document.getElementById('btnModalCancel');

        if (!modal || !btnConfirm || !btnCancel) {
            resolve(confirm(`${title}\n\n${message.replace(/<[^>]*>/g, '').replace(/\*\*/g, '')}`));
            return;
        }

        document.getElementById('modalTitle').innerText = title;
        const msgEl = document.getElementById('modalMessage');
        if (msgEl) msgEl.innerHTML = formatModalMessage(message);
        btnCancel.style.display = 'inline-block';
        btnCancel.innerText = cancelText;
        btnConfirm.style.display = 'inline-block';
        btnConfirm.innerText = confirmText;
        modal.style.display = 'flex';

        const cleanup = () => {
            modal.style.display = 'none';
            btnConfirm.removeEventListener('click', onConfirm);
            btnCancel.removeEventListener('click', onCancel);
        };
        const onConfirm = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        btnConfirm.addEventListener('click', onConfirm);
        btnCancel.addEventListener('click', onCancel);
    });
}

function customAlert(message, title = "Información", btnText = "Cerrar") {
    return new Promise((resolve) => {
        const modal = document.getElementById('customModal');
        const btnConfirm = document.getElementById('btnModalConfirm');
        const btnCancel = document.getElementById('btnModalCancel');

        if (!modal || !btnConfirm) {
            alert(`${title}\n\n${message.replace(/<[^>]*>/g, '').replace(/\*\*/g, '')}`);
            resolve(true);
            return;
        }

        document.getElementById('modalTitle').innerText = title;
        const msgEl = document.getElementById('modalMessage');
        if (msgEl) msgEl.innerHTML = formatModalMessage(message);
        if (btnCancel) btnCancel.style.display = 'none';
        btnConfirm.style.display = 'inline-block';
        btnConfirm.innerText = btnText;
        modal.style.display = 'flex';

        const cleanup = () => {
            modal.style.display = 'none';
            if (btnCancel) {
                btnCancel.style.display = 'inline-block';
                btnCancel.innerText = 'Cancelar';
            }
            btnConfirm.innerText = 'Confirmar';
            btnConfirm.removeEventListener('click', onConfirm);
        };
        const onConfirm = () => { cleanup(); resolve(true); };

        btnConfirm.addEventListener('click', onConfirm);
    });
}

function customPrompt(message, title = "Ingreso de datos", placeholder = "", inputType = "text") {
    return new Promise((resolve) => {
        const modal = document.getElementById('customModal');
        const btnConfirm = document.getElementById('btnModalConfirm');
        const btnCancel = document.getElementById('btnModalCancel');
        const inputContainer = document.getElementById('modalInputContainer');
        const modalInput = document.getElementById('modalInput');

        if (!modal || !btnConfirm || !btnCancel || !modalInput) {
            resolve(prompt(`${title}\n\n${message.replace(/<[^>]*>/g, '').replace(/\*\*/g, '')}`) || null);
            return;
        }

        document.getElementById('modalTitle').innerText = title;
        const msgEl = document.getElementById('modalMessage');
        if (msgEl) msgEl.innerHTML = formatModalMessage(message);
        if (inputContainer) inputContainer.style.display = 'block';
        modalInput.value = "";
        modalInput.placeholder = placeholder;
        modalInput.type = inputType;
        modal.style.display = 'flex';
        setTimeout(() => modalInput.focus(), 100);

        const cleanup = () => {
            modal.style.display = 'none';
            if (inputContainer) inputContainer.style.display = 'none';
            btnConfirm.removeEventListener('click', onConfirm);
            btnCancel.removeEventListener('click', onCancel);
        };
        const onConfirm = () => {
            const val = modalInput.value;
            cleanup();
            resolve(val);
        };
        const onCancel = () => {
            cleanup();
            resolve(null);
        };

        btnConfirm.addEventListener('click', onConfirm);
        btnCancel.addEventListener('click', onCancel);
    });
}

function promptUnsavedProgramasModal() {
    return new Promise((resolve) => {
        const modal = document.getElementById('customModal');
        const titleEl = document.getElementById('modalTitle');
        const msgEl = document.getElementById('modalMessage');
        const btnConfirm = document.getElementById('btnModalConfirm');
        const btnCancel = document.getElementById('btnModalCancel');

        if (!modal || !btnConfirm || !btnCancel) {
            if (confirm("Tienes cambios sin guardar en la programación. ¿Deseas guardarlos?")) {
                resolve('save');
            } else {
                resolve('discard');
            }
            return;
        }

        titleEl.innerText = "Cambios sin guardar";
        msgEl.innerText = "Tienes modificaciones sin guardar en los cronogramas. ¿Deseas guardar los cambios antes de salir?";

        const footer = btnConfirm.parentElement;
        const oldContent = footer.innerHTML;

        footer.innerHTML = `
            <button class="btn outline" id="btnOptDiscard" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem;">Descartar</button>
            <button class="btn outline" id="btnOptCancel" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem; color: var(--danger); border-color: var(--danger);">Cancelar</button>
            <button class="btn" id="btnOptSave" style="width: auto; padding: 0.4rem 0.8rem; font-size: 0.85rem;">Guardar</button>
        `;

        modal.style.display = 'flex';

        const cleanup = (choice) => {
            modal.style.display = 'none';
            footer.innerHTML = oldContent;
            resolve(choice);
        };

        document.getElementById('btnOptSave').onclick = () => cleanup('save');
        document.getElementById('btnOptDiscard').onclick = () => cleanup('discard');
        document.getElementById('btnOptCancel').onclick = () => cleanup('cancel');
    });
}

// === GESTIÓN DE PESTAÑAS (SPA) ===
async function switchTab(btn, target) {
    const currentActiveContainer = document.querySelector('.container.active');
    const isLeavingProgramacion = currentActiveContainer && currentActiveContainer.id === 'tab-programacion' && target !== 'programacion';

    if (unsavedProgramasChanges && isLeavingProgramacion) {
        const choice = await promptUnsavedProgramasModal();
        if (choice === 'cancel') {
            return;
        } else if (choice === 'save') {
            const btnSave = document.getElementById('btnGuardarCronograma');
            if (btnSave) btnSave.click();
            unsavedProgramasChanges = false;
        } else if (choice === 'discard') {
            unsavedProgramasChanges = false;
            if (lastProgramasData) updateProgramasUI(lastProgramasData);
        }
    }

    if (unsavedChanges) {
        if (!await customConfirm("Tienes cambios sin guardar en la configuración. ¿Deseas salir de todas formas?", "Cambios sin guardar", "Salir sin guardar", "Permanecer")) {
            return;
        }
        unsavedChanges = false;
    }
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.container').forEach(c => c.classList.remove('active'));

    let activeNavBtn = null;
    if (btn && btn.classList) {
        btn.classList.add('active');
        activeNavBtn = btn;
    } else if (typeof btn === 'string') {
        const btnElem = document.querySelector(`nav [data-target="${btn}"]`);
        if (btnElem) {
            btnElem.classList.add('active');
            activeNavBtn = btnElem;
        }
    }

    if (activeNavBtn && typeof activeNavBtn.scrollIntoView === 'function') {
        try {
            activeNavBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch(e){}
    }

    const targetElem = document.getElementById(`tab-${target}`);
    if (targetElem) targetElem.classList.add('active');

    if (target === "tecnicos" && typeof loadAdminGlobal === "function") {
        loadAdminGlobal();
        loadTecnicosUI();
    }

    if (target === "configuracion" && typeof loadCuentasCompartidasUI === "function") {
        loadCuentasCompartidasUI();
    }

    if (target === "ayuda" && typeof updateEquipoInfoAyuda === "function") {
        updateEquipoInfoAyuda();
    }

    initHelpButtons();
}

document.querySelectorAll('nav button').forEach(btn => {
    btn.onclick = () => {
        const target = btn.dataset.target;
        if (target) {
            switchTab(btn, target);
        }
    };
});

// === CÁLCULOS DE PRÓXIMO EVENTO Y TEMPORADA ===
function obtenerListaProgramas() {
    const items = [];
    const rows = document.querySelectorAll('#cronogramaContainer .crono-row');
    if (rows && rows.length > 0) {
        rows.forEach(row => {
            const timeInp = row.querySelector('.inp-time');
            const durInp = row.querySelector('.inp-dur');
            const dosisInp = row.querySelector('.inp-dosis');
            if (!timeInp || !durInp) return;

            let timeVal = timeInp.value;
            const durVal = parseInt(durInp.value) || 0;
            const dosifica = dosisInp ? dosisInp.checked : false;

            let diasStr = "";
            row.querySelectorAll('.day-btn').forEach((btn, idx) => {
                if (btn.classList.contains('active')) diasStr += idx;
            });

            if (timeVal && durVal > 0) {
                items.push({
                    on: timeVal,
                    duracion: durVal,
                    dosifica: dosifica,
                    dias: diasStr || "0123456"
                });
            }
        });
    }

    if (items.length > 0) return items;

    if (typeof lastProgramasData !== 'undefined' && lastProgramasData) {
        for (let i = 1; i <= 10; i++) {
            const inicio = lastProgramasData[`PR${i}_inicio`];
            const duracion = lastProgramasData[`PR${i}_duracion_min`];
            const dosifica = lastProgramasData[`PR${i}_dosifica`];
            const dias = lastProgramasData[`PR${i}_dias`];
            if (inicio && duracion > 0) {
                const diasStr = Array.isArray(dias) ? dias.join("") : (dias !== undefined ? String(dias) : "0123456");
                items.push({
                    on: inicio,
                    duracion: duracion,
                    dosifica: !!dosifica,
                    dias: diasStr
                });
            }
        }
    }

    if (items.length > 0) return items;
    return [{ on: "21:00", duracion: 60, dosifica: true, dias: "0123456" }];
}

function esTemporadaAlta() {
    if (!lastConfigData) return true;
    const inicio = lastConfigData.temporada_alta_inicio || "12-01";
    const fin = lastConfigData.temporada_alta_fin || "03-31";

    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const actual = `${mm}-${dd}`;

    if (inicio <= fin) {
        return actual >= inicio && actual <= fin;
    } else {
        return actual >= inicio || actual <= fin;
    }
}

function calcularProximoEvento() {
    const cron = obtenerListaProgramas();
    if (!cron || cron.length === 0) return null;

    const now = new Date();
    const currentJsDay = now.getDay();
    const currentMins = now.getHours() * 60 + now.getMinutes();

    let candidates = [];

    for (let d = 0; d < 7; d++) {
        const targetJsDay = (currentJsDay + d) % 7;
        const cronoDayIndex = (targetJsDay + 6) % 7;
        const cronoDayStr = String(cronoDayIndex);

        for (let item of cron) {
            if (!item.on || item.duracion <= 0) continue;
            if (item.dias && item.dias.includes(cronoDayStr)) {
                let timeStr = item.on;
                if (!timeStr.includes(":") && timeStr.length === 4) {
                    timeStr = `${timeStr.substring(0, 2)}:${timeStr.substring(2, 4)}`;
                }
                const parts = timeStr.split(":");
                const itemMins = parseInt(parts[0]) * 60 + parseInt(parts[1]);

                if (d === 0 && itemMins <= currentMins) continue;

                candidates.push({
                    dayOffset: d,
                    targetJsDay: targetJsDay,
                    mins: itemMins,
                    timeStr: timeStr,
                    duracionMin: item.duracion,
                    dosifica: (item.dosifica === true || item.dosis === 1 || item.dosis === true)
                });
            }
        }
        if (candidates.length > 0) break;
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => a.mins - b.mins);
    const best = candidates[0];

    const nombresDias = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    let diaTexto = "";
    if (best.dayOffset === 0) diaTexto = `hoy a las ${best.timeStr}h`;
    else if (best.dayOffset === 1) diaTexto = `mañana a las ${best.timeStr}h`;
    else diaTexto = `el ${nombresDias[best.targetJsDay]} a las ${best.timeStr}h`;

    const esDosis = best.dosifica;
    const tipo = esDosis ? "Dosis" : "Filtrado";

    let duracionTexto = "";
    let esDobleDosis = false;
    if (esDosis) {
        let baseSec = (lastConfigData && lastConfigData.tdosis_seg) ? lastConfigData.tdosis_seg : 300;
        if (!esTemporadaAlta()) {
            const ajuste = (lastConfigData && lastConfigData.ajuste_baja !== undefined) ? parseInt(lastConfigData.ajuste_baja) : 10;
            baseSec = Math.floor(baseSec * (ajuste / 100));
        }
        esDobleDosis = (globalRefuerzo === 1 || globalRefuerzo === true || globalRefuerzo === "1");
        if (!esDobleDosis && globalTempComp && globalTemp !== null && globalTemp >= 29.0) {
            const intervalDays = globalTemp > 32.0 ? 3 : 4;
            const intervalSecs = intervalDays * 24 * 3600;
            const nowEpoch = Math.floor(Date.now() / 1000);
            const timeSinceLastBooster = nowEpoch - globalUltRefTs;
            const timeRemaining = intervalSecs - timeSinceLastBooster;
            if (timeRemaining <= 300 || globalUltRefTs === 0) {
                esDobleDosis = true;
            }
        }

        if (esDobleDosis) {
            baseSec *= 2;
        }
        const m = Math.floor(baseSec / 60);
        const s = baseSec % 60;
        duracionTexto = `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    } else {
        const m = best.duracionMin;
        duracionTexto = `${m} min`;
    }

    return {
        tipo: tipo,
        diaTexto: diaTexto,
        duracionTexto: duracionTexto,
        esDosis: esDosis,
        refuerzoActivo: esDobleDosis,
        esTemporadaAlta: esTemporadaAlta()
    };
}

function actualizarPanelTemporada() {
    const iconTemp = document.getElementById('iconTemporada');
    const lblTitulo = document.getElementById('lblTemporadaTitulo');
    const lblFechas = document.getElementById('lblTemporadaFechas');

    const esAlta = esTemporadaAlta();
    if (lblTitulo) {
        lblTitulo.innerText = esAlta ? "ALTA" : "BAJA";
        lblTitulo.style.color = esAlta ? "var(--warning)" : "var(--accent)";
    }
    if (iconTemp) {
        iconTemp.innerText = esAlta ? "wb_sunny" : "ac_unit";
        iconTemp.style.color = esAlta ? "var(--warning)" : "var(--accent)";
    }
    if (lblFechas && lastConfigData) {
        let ini = lastConfigData.temporada_alta_inicio || "12-01";
        let fin = lastConfigData.temporada_alta_fin || "03-31";

        if (!esAlta) {
            const shiftDateStr = (md, offsetDays) => {
                if (!md || !md.includes("-")) return md;
                const parts = md.split("-");
                const d = new Date(2024, parseInt(parts[0]) - 1, parseInt(parts[1]));
                d.setDate(d.getDate() + offsetDays);
                const mm = String(d.getMonth() + 1).padStart(2, '0');
                const dd = String(d.getDate()).padStart(2, '0');
                return `${mm}-${dd}`;
            };
            const bajaIni = shiftDateStr(fin, 1);
            const bajaFin = shiftDateStr(ini, -1);
            ini = bajaIni;
            fin = bajaFin;
        }

        const fmt = (str) => {
            if (!str || !str.includes("-")) return str;
            const p = str.split("-");
            return `${p[1]}/${p[0]}`;
        };
        lblFechas.innerText = `${fmt(ini)} al ${fmt(fin)}`;
    }
}

// === AUTENTICACIÓN FIREBASE Y CONTROL DE USUARIOS Y ROLES ===
const txtEmail = document.getElementById('txtEmail');
const txtPassword = document.getElementById('txtPassword');
const txtNombre = document.getElementById('txtNombre');
const btnActionAuth = document.getElementById('btnActionAuth');
const textActionAuth = document.getElementById('textActionAuth');
const iconActionAuth = document.getElementById('iconActionAuth');
const textGoogleAuth = document.getElementById('textGoogleAuth');
const lblAuthSubtitle = document.getElementById('lblAuthSubtitle');
const lnkAuthSwitch = document.getElementById('lnkAuthSwitch');
const lblAuthSwitchText = document.getElementById('lblAuthSwitchText');
const groupNombre = document.getElementById('groupNombre');
const wrapForgotPassword = document.getElementById('wrapForgotPassword');
const lnkForgotPassword = document.getElementById('lnkForgotPassword');
const boxRegisterHelp = document.getElementById('boxRegisterHelp');
const lblAuthError = document.getElementById('lblAuthError');
const tabAuthLogin = document.getElementById('tabAuthLogin');
const tabAuthRegister = document.getElementById('tabAuthRegister');
let authMode = "LOGIN";

function setAuthMode(mode) {
    authMode = mode;
    if (lblAuthError) {
        lblAuthError.innerHTML = "";
        lblAuthError.style.display = "none";
    }

    if (mode === "LOGIN") {
        if (tabAuthLogin) tabAuthLogin.classList.add('active');
        if (tabAuthRegister) tabAuthRegister.classList.remove('active');
        if (groupNombre) groupNombre.style.display = "none";
        if (wrapForgotPassword) wrapForgotPassword.style.display = "block";
        if (textActionAuth) textActionAuth.innerText = "Iniciar Sesión";
        if (iconActionAuth) iconActionAuth.innerText = "login";
        if (textGoogleAuth) textGoogleAuth.innerText = "Continuar con Google";
        if (lblAuthSubtitle) lblAuthSubtitle.innerText = "Ingresá a tu cuenta para controlar tu equipo.";
        if (lblAuthSwitchText) lblAuthSwitchText.innerText = "¿No tienes cuenta?";
        if (lnkAuthSwitch) lnkAuthSwitch.innerText = "Crear una cuenta";
        if (boxRegisterHelp) boxRegisterHelp.style.display = "none";
    } else {
        if (tabAuthRegister) tabAuthRegister.classList.add('active');
        if (tabAuthLogin) tabAuthLogin.classList.remove('active');
        if (groupNombre) groupNombre.style.display = "block";
        if (wrapForgotPassword) wrapForgotPassword.style.display = "none";
        if (textActionAuth) textActionAuth.innerText = "Crear mi Cuenta";
        if (iconActionAuth) iconActionAuth.innerText = "person_add";
        if (textGoogleAuth) textGoogleAuth.innerText = "Registrarme con Google";
        if (lblAuthSubtitle) lblAuthSubtitle.innerText = "¿Primera vez? Creá tu cuenta para vincular tu Dosimat.";
        if (lblAuthSwitchText) lblAuthSwitchText.innerText = "¿Ya tienes cuenta?";
        if (lnkAuthSwitch) lnkAuthSwitch.innerText = "Inicia sesión";
        if (boxRegisterHelp) boxRegisterHelp.style.display = "block";
    }
}
window.setAuthMode = setAuthMode;

if (tabAuthLogin) tabAuthLogin.onclick = () => setAuthMode("LOGIN");
if (tabAuthRegister) tabAuthRegister.onclick = () => setAuthMode("REGISTER");

if (lnkAuthSwitch) {
    lnkAuthSwitch.onclick = (e) => {
        e.preventDefault();
        setAuthMode(authMode === "LOGIN" ? "REGISTER" : "LOGIN");
    };
}

if (lnkForgotPassword) {
    lnkForgotPassword.onclick = async (e) => {
        e.preventDefault();
        let email = (txtEmail ? txtEmail.value : "").trim().toLowerCase();
        if (!email || !email.includes("@") || !email.includes(".")) {
            const prompted = await customPrompt(
                "Ingresá tu correo electrónico registrado para enviarte el enlace de recuperación:",
                "Recuperar Contraseña",
                "ejemplo@correo.com"
            );
            if (!prompted) return;
            email = String(prompted).trim().toLowerCase();
        }
        if (!email || !email.includes("@") || !email.includes(".")) {
            customAlert("Por favor ingresá un correo electrónico válido.", "Correo Inválido");
            return;
        }

        try {
            showToast("Enviando correo de recuperación...");
            await sendPasswordResetEmail(auth, email);
            customAlert(
                `Te enviamos un correo a:\n${email}\n\nRevisá tu bandeja de entrada o carpeta de Spam y hacé clic en el enlace para generar tu nueva contraseña.`,
                "Enlace Enviado"
            );
        } catch (err) {
            console.error("Error al enviar email de recuperación:", err);
            let msg = "No se pudo enviar el correo de recuperación.";
            if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
                msg = "No existe ninguna cuenta registrada con ese correo electrónico.";
            } else if (err.code === 'auth/invalid-email') {
                msg = "El formato del correo electrónico no es válido.";
            } else if (err.message) {
                msg += " (" + err.message + ")";
            }
            customAlert(msg, "Error");
        }
    };
}

if (btnActionAuth) {
    btnActionAuth.onclick = async () => {
        const email = (txtEmail ? txtEmail.value : "").trim();
        const password = (txtPassword ? txtPassword.value : "").trim();
        if (lblAuthError) {
            lblAuthError.innerHTML = "";
            lblAuthError.style.display = "none";
        }

        if (!email || !password) {
            if (lblAuthError) {
                lblAuthError.innerText = "Por favor, completa tu correo y contraseña.";
                lblAuthError.style.display = "block";
            }
            return;
        }

        try {
            if (authMode === "LOGIN") {
                await signInWithEmailAndPassword(auth, email, password);
                if (proAuth) {
                    signInWithEmailAndPassword(proAuth, email, password).catch(() => {});
                }
            } else {
                const nombre = txtNombre ? txtNombre.value.trim() : "";
                if (!nombre) {
                    if (lblAuthError) {
                        lblAuthError.innerText = "Por favor ingresa tu nombre completo.";
                        lblAuthError.style.display = "block";
                    }
                    return;
                }
                const res = await createUserWithEmailAndPassword(auth, email, password);
                await updateProfile(res.user, { displayName: nombre });
            }
        } catch (e) {
            console.error("Error Auth:", e);
            if (!lblAuthError) return;
            lblAuthError.style.display = "block";

            if (authMode === "LOGIN") {
                if (e.code === 'auth/user-not-found' || e.code === 'auth/invalid-credential' || e.code === 'auth/invalid-login-credentials') {
                    lblAuthError.innerHTML = `
                        <div style="font-weight: 600;">⚠️ No pudimos iniciar sesión con estos datos.</div>
                        <div style="margin-top: 6px; font-size: 0.82rem; color: var(--text-main);">
                            ¿Es tu primera vez usando la app?
                            <br><a href="#" id="lnkErrorSwitchRegister" style="color: var(--accent); font-weight: 700; text-decoration: underline;">👉 Toca aquí para Crear tu Cuenta</a>
                        </div>
                    `;
                    const lnkErr = document.getElementById('lnkErrorSwitchRegister');
                    if (lnkErr) lnkErr.onclick = (ev) => {
                        ev.preventDefault();
                        setAuthMode("REGISTER");
                    };
                } else if (e.code === 'auth/wrong-password') {
                    lblAuthError.innerText = "Contraseña incorrecta. Verifícala o recuperala con '¿Olvidaste tu contraseña?'.";
                } else if (e.code === 'auth/invalid-email') {
                    lblAuthError.innerText = "El formato de correo electrónico no es válido.";
                } else {
                    lblAuthError.innerText = "Error: " + (e.message || e.code);
                }
            } else {
                // Modo REGISTER
                if (e.code === 'auth/email-already-in-use') {
                    lblAuthError.innerHTML = `
                        <div style="font-weight: 600;">ℹ️ Ya existe una cuenta registrada con este correo.</div>
                        <div style="margin-top: 6px; font-size: 0.82rem; color: var(--text-main);">
                            <a href="#" id="lnkErrorSwitchLogin" style="color: var(--accent); font-weight: 700; text-decoration: underline;">👉 Toca aquí para Iniciar Sesión con tu contraseña</a>
                        </div>
                    `;
                    const lnkErr = document.getElementById('lnkErrorSwitchLogin');
                    if (lnkErr) lnkErr.onclick = (ev) => {
                        ev.preventDefault();
                        setAuthMode("LOGIN");
                    };
                } else if (e.code === 'auth/weak-password') {
                    lblAuthError.innerText = "La contraseña debe tener al menos 6 caracteres.";
                } else if (e.code === 'auth/invalid-email') {
                    lblAuthError.innerText = "El formato de correo electrónico no es válido.";
                } else {
                    lblAuthError.innerText = "Error al crear cuenta: " + (e.message || e.code);
                }
            }
        }
    };
}

const btnGoogleAuth = document.getElementById('btnGoogleAuth');
if (btnGoogleAuth) {
    btnGoogleAuth.onclick = async () => {
        const provider = new GoogleAuthProvider();
        try {
            await signInWithPopup(auth, provider);
        } catch (e) {
            showToast("Error en inicio con Google: " + e.message, true);
        }
    };
}

async function loginAsSharedGuest(guestEmail) {
    let cleanEmail = String(guestEmail || "").trim().toLowerCase();
    
    if (!cleanEmail) {
        const txtE = document.getElementById('txtEmail');
        if (txtE && txtE.value.trim()) {
            cleanEmail = txtE.value.trim().toLowerCase();
        }
    }

    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
        const prompted = await customPrompt(
            "Ingresá el correo electrónico donde fuiste autorizado como Cuenta Compartida:",
            "Acceso Cuenta Compartida (Sin Clave)",
            "ejemplo@correo.com"
        );
        if (!prompted) return;
        cleanEmail = String(prompted).trim().toLowerCase();
    }

    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
        customAlert("Por favor ingresa un correo electrónico válido.");
        return;
    }

    showToast("Verificando autorización en la nube...");

    try {
        const GUEST_SYSTEM_EMAIL = "guest_access@dosimat.iot";
        const GUEST_SYSTEM_PASS = "DosimatGuest2026!Secure";

        // Asegurar autenticación del sistema para invitados
        if (!auth.currentUser || auth.currentUser.email !== GUEST_SYSTEM_EMAIL) {
            try {
                await signInWithEmailAndPassword(auth, GUEST_SYSTEM_EMAIL, GUEST_SYSTEM_PASS);
            } catch (eAuth) {
                if (eAuth.code === 'auth/user-not-found' || eAuth.code === 'auth/invalid-credential' || eAuth.code === 'auth/invalid-login-credentials') {
                    try {
                        await createUserWithEmailAndPassword(auth, GUEST_SYSTEM_EMAIL, GUEST_SYSTEM_PASS);
                    } catch (eCreate) {
                        await signInWithEmailAndPassword(auth, GUEST_SYSTEM_EMAIL, GUEST_SYSTEM_PASS);
                    }
                } else {
                    throw eAuth;
                }
            }
        }

        const emailKey = cleanEmail.replace(/[^a-zA-Z0-9]/g, "_");
        let foundMac = null;
        let ownerEmail = "el titular del equipo";

        // 1. Buscar en accesos_compartidos
        try {
            const qShared = query(
                collection(db, "accesos_compartidos"),
                where("email", "==", cleanEmail),
                where("activo", "==", true)
            );
            const sharedSnap = await getDocs(qShared);
            if (!sharedSnap.empty) {
                const sdata = sharedSnap.docs[0].data();
                foundMac = sdata.mac;
                ownerEmail = sdata.owner_email || ownerEmail;
            }
        } catch (e1) {
            console.warn("Consulta accesos_compartidos:", e1);
        }

        // 2. Fallback directo en subcolecciones
        if (!foundMac) {
            try {
                const eqSnap = await getDocs(collection(db, "equipos"));
                for (const eqDoc of eqSnap.docs) {
                    try {
                        const shareDoc = await getDoc(doc(db, "equipos", eqDoc.id, "cuentas_compartidas", emailKey));
                        if (shareDoc.exists() && shareDoc.data().activo !== false) {
                            foundMac = eqDoc.id;
                            ownerEmail = shareDoc.data().creado_por || ownerEmail;
                            setDoc(doc(db, "accesos_compartidos", `${emailKey}_${eqDoc.id}`), {
                                email: cleanEmail,
                                mac: eqDoc.id,
                                owner_email: ownerEmail,
                                activo: true,
                                creado_el: Date.now()
                            }, { merge: true }).catch(() => {});
                            break;
                        }
                    } catch (errSub) {}
                }
            } catch (e2) {
                console.warn("Consulta fallback equipos:", e2);
            }
        }

        if (!foundMac) {
            localStorage.removeItem("dosimat_guest_email");
            await signOut(auth).catch(() => {});
            customAlert(
                `El correo ${cleanEmail} no cuenta con autorizaciones activas de ningún dosificador.\n\nSolicita al titular del equipo que agregue tu correo en la sección Ajustes > Cuentas Compartidas.`,
                "Acceso No Autorizado"
            );
            return;
        }

        // 3. Acceso confirmado: guardar en localStorage
        localStorage.setItem("dosimat_guest_email", cleanEmail);
        isCurrentMacShared = true;
        currentMacOwnerEmail = ownerEmail;
        currentMac = foundMac;

        const authOverlay = document.getElementById('authOverlay');
        const userBar = document.getElementById('userBar');
        const lblUserName = document.getElementById('lblUserName');
        if (authOverlay) authOverlay.style.display = 'none';
        if (userBar) userBar.style.display = 'flex';
        if (lblUserName) {
            lblUserName.innerText = `${cleanEmail} (Invitado)`;
            lblUserName.style.display = 'block';
        }

        connectNube();
        if (typeof syncDosimatProClient === "function") syncDosimatProClient();
        if (typeof syncEquipmentLocation === "function" && currentMac) syncEquipmentLocation(currentMac);

        showToast(`🎉 Conectado a equipo compartido (Autorizado por ${ownerEmail})`);

    } catch (err) {
        console.error("Error al ingresar como invitado:", err);
        customAlert("Error al verificar acceso: " + err.message);
    }
}

window.loginAsSharedGuest = loginAsSharedGuest;

const btnGuestAuth = document.getElementById('btnGuestAuth');
if (btnGuestAuth) {
    btnGuestAuth.onclick = () => {
        const txtE = document.getElementById('txtEmail');
        const email = txtE ? txtE.value.trim() : "";
        loginAsSharedGuest(email);
    };
}

const btnSignOut = document.getElementById('btnSignOut') || document.getElementById('btnLogout');
if (btnSignOut) {
    btnSignOut.onclick = async () => {
        if (await customConfirm("¿Estás seguro que deseas cerrar sesión?", "Cerrar sesión")) {
            if (window.techValveOpen) {
                sendCommand({ comando: "SET_VALVE_MANUAL", estado: false });
                window.techValveOpen = false;
                const btnTV = document.getElementById('btnTechValve');
                if (btnTV) {
                    btnTV.innerText = "ABRIR";
                    btnTV.style.backgroundColor = "transparent";
                    btnTV.style.color = "var(--text-main)";
                }
            }
            if (unsubscribeFirestore) { unsubscribeFirestore(); unsubscribeFirestore = null; }
            if (unsubscribeConfig) { unsubscribeConfig(); unsubscribeConfig = null; }
            if (unsubscribeProgramas) { unsubscribeProgramas(); unsubscribeProgramas = null; }
            if (unsubscribeLogs) { unsubscribeLogs(); unsubscribeLogs = null; }
            if (mqttClient) { try { mqttClient.disconnect(); } catch (e) { } mqttClient = null; }

            currentMac = null;
            localStorage.removeItem("dosimat_last_mac");
            localStorage.removeItem("dosimat_guest_email");
            localStorage.removeItem("dosimat_connectivity_mode");
            if (typeof setAppConnectivityMode === "function") {
                setAppConnectivityMode("WIFI_CLOUD", false, false);
            }
            await signOut(auth);
            showToast("Sesión cerrada.");
        }
    };
}

async function checkUserRole(user) {
    const navTecnicos = document.getElementById('navTecnicos');
    const cardGestion = document.getElementById('cardGestionTecnicos');
    const cardConfigSoporte = document.getElementById('cardConfigSoporte');
    const groupWifiClientEmail = document.getElementById('groupWifiClientEmail');

    if (navTecnicos) navTecnicos.style.display = "none";
    if (cardGestion) cardGestion.style.display = "none";
    if (cardConfigSoporte) cardConfigSoporte.style.display = "none";
    if (groupWifiClientEmail) groupWifiClientEmail.style.display = "none";

    if (!user || !user.email) return;
    const email = user.email.toLowerCase().trim();

    let isSuper = (email === "gab.aldazabal@gmail.com" || email === "gab.aldazabal@gmail.com.ar");
    let isTecnico = isSuper;

    if (!isSuper) {
        try {
            const tecDoc = await getDoc(doc(db, "administradores", email));
            if (tecDoc.exists() && tecDoc.data() && (tecDoc.data().rol === "tecnico" || tecDoc.data().rol === "admin")) {
                isTecnico = true;
            } else {
                isTecnico = false;
            }
        } catch (e) {
            isTecnico = false;
        }
    }

    userEsTecnicoOAdmin = (isSuper || isTecnico);
    localStorage.setItem("dosimat_user_role", isSuper ? "super_admin" : (isTecnico ? "tecnico" : "user"));
    if (typeof actualizarModeloControlPermisos === "function") actualizarModeloControlPermisos();

    if (navTecnicos) {
        navTecnicos.style.display = (isSuper || isTecnico) ? "flex" : "none";
    }

    if (cardGestion) {
        cardGestion.style.display = isSuper ? "block" : "none";
    }

    const cardPinTecnico = document.getElementById('cardPinTecnico');
    if (cardPinTecnico) {
        cardPinTecnico.style.display = isSuper ? "block" : "none";
    }

    if (cardConfigSoporte) {
        cardConfigSoporte.style.display = (isSuper || isTecnico) ? "block" : "none";
    }

    if (groupWifiClientEmail) {
        groupWifiClientEmail.style.display = (isSuper || isTecnico) ? "block" : "none";
    }

    const btnLimpiarHistorial = document.getElementById('btnLimpiarHistorial');
    if (btnLimpiarHistorial) {
        btnLimpiarHistorial.style.display = "flex";
    }

    const techValveControl = document.getElementById('techValveControl');
    if (techValveControl) {
        techValveControl.style.display = (isSuper || isTecnico) ? "flex" : "none";
    }

    if (isSuper || isTecnico) {
        loadAdminGlobal();
        loadTecnicosUI();
        if (isSuper) loadPinTecnicoAdmin();
    } else {
        const activeTab = document.querySelector('.container.active');
        if (activeTab && activeTab.id === 'tab-tecnicos') {
            switchTab(document.querySelector('nav [data-target="dashboard"]'), 'dashboard');
        }
    }
}

onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    const authOverlay = document.getElementById('authOverlay');
    const userBar = document.getElementById('userBar');
    const lblUserName = document.getElementById('lblUserName');

    const GUEST_SYSTEM_EMAIL = "guest_access@dosimat.iot";
    const isGuest = user && user.email && user.email.toLowerCase() === GUEST_SYSTEM_EMAIL;
    const guestEmailStored = localStorage.getItem("dosimat_guest_email");

    if (user) {
        if (isGuest && !guestEmailStored) {
            if (authOverlay) authOverlay.style.display = 'flex';
            if (userBar) userBar.style.display = 'none';
            if (lblUserName) lblUserName.style.display = 'none';
            setConexionModo("OFFLINE");
            return;
        }

        if (authOverlay) authOverlay.style.display = 'none';
        if (userBar) userBar.style.display = 'flex';
        if (lblUserName) {
            if (isGuest && guestEmailStored) {
                lblUserName.innerText = `${guestEmailStored} (Invitado)`;
            } else {
                lblUserName.innerText = user.displayName || user.email;
            }
            lblUserName.style.display = 'block';
        }

        if (!isGuest) {
            checkUserRole(user);

            // Ensure root document exists so it can be queried by getDocs(collection(db, "usuarios"))
            if (user.email) {
                const uDocRef = doc(db, "usuarios", user.uid);
                setDoc(uDocRef, {
                    email: user.email,
                    nombre: user.displayName || user.email,
                    ultima_conexion: new Date()
                }, { merge: true }).catch(e => console.error("Error setting user doc:", e));
            }
            
            const pendingMac = localStorage.getItem('pending_link_mac');
            if (pendingMac) {
                await vincularEquipo(pendingMac);
                currentMac = pendingMac;
                localStorage.removeItem('pending_link_mac');

                const pendingSsid = localStorage.getItem('pending_wifi_ssid');
                const pendingPwd = localStorage.getItem('pending_wifi_pwd');
                if (pendingSsid) {
                    sendCommand({ comando: "SET_WIFI", ssid: pendingSsid, pwd: pendingPwd || "" });
                    localStorage.removeItem('pending_wifi_ssid');
                    localStorage.removeItem('pending_wifi_pwd');
                    showToast(`Equipo ${pendingMac} vinculado a tu cuenta y datos de WiFi enviados.`);
                } else {
                    showToast(`Equipo ${pendingMac} vinculado a tu cuenta.`);
                }
            }
        }

        try {
            isCurrentMacShared = false;
            currentMacOwnerEmail = "";
            let macToConnect = null;

            if (!isGuest) {
                const userDoc = await getDoc(doc(db, "usuarios", user.uid));
                if (userDoc.exists()) {
                    const udata = userDoc.data();
                    if (udata.id_equipo) macToConnect = udata.id_equipo;
                    else if (udata.equipos && udata.equipos.length > 0) macToConnect = udata.equipos[0];
                }
                if (!macToConnect) {
                    const snap = await getDocs(collection(db, "usuarios", user.uid, "equipos_asignados"));
                    if (!snap.empty) {
                        macToConnect = snap.docs[0].id;
                    }
                }

                // Si no tiene equipo asignado en su documento de usuario, verificar si un técnico preasignó un equipo a su email
                if (!macToConnect && user.email) {
                    const userCleanEmail = user.email.toLowerCase().trim();
                    try {
                        const qOwner = query(collection(db, "equipos"), where("owner_email", "==", userCleanEmail));
                        const ownerSnap = await getDocs(qOwner);
                        if (!ownerSnap.empty) {
                            const foundEq = ownerSnap.docs[0];
                            macToConnect = foundEq.id;
                            await vincularEquipo(macToConnect);
                            showToast(`🎉 ¡Bienvenido! Tu dosificador (${macToConnect}) se vinculó automáticamente a tu cuenta.`);
                        }
                    } catch (eOwner) {
                        console.warn("Aviso buscando equipo preasignado por email:", eOwner);
                    }
                }
            }

            // Si es invitado o no tiene equipo propio, verificar si tiene Cuentas Compartidas asignadas
            const effectiveEmail = (isGuest ? guestEmailStored : user.email || "").toLowerCase().trim();
            if (!macToConnect && effectiveEmail) {
                const uEmail = effectiveEmail;
                try {
                    const qShared = query(
                        collection(db, "accesos_compartidos"),
                        where("email", "==", uEmail),
                        where("activo", "==", true)
                    );
                    const sharedSnap = await getDocs(qShared);
                    if (!sharedSnap.empty) {
                        const sharedData = sharedSnap.docs[0].data();
                        macToConnect = sharedData.mac;
                        isCurrentMacShared = true;
                        currentMacOwnerEmail = sharedData.owner_email || "el titular del equipo";
                    }
                } catch (errShared) {
                    console.warn("Aviso buscando accesos compartidos:", errShared);
                }

                // Fallback directo: Si no se encontró en accesos_compartidos, verificar subcolecciones de equipos
                if (!macToConnect) {
                    try {
                        const emailKey = uEmail.replace(/[^a-zA-Z0-9]/g, "_");
                        const eqSnap = await getDocs(collection(db, "equipos"));
                        for (const eqDoc of eqSnap.docs) {
                            try {
                                const shareDoc = await getDoc(doc(db, "equipos", eqDoc.id, "cuentas_compartidas", emailKey));
                                if (shareDoc.exists() && shareDoc.data().activo !== false) {
                                    macToConnect = eqDoc.id;
                                    isCurrentMacShared = true;
                                    currentMacOwnerEmail = shareDoc.data().creado_por || "el titular del equipo";
                                    // Sincronizar en la colección raíz accesos_compartidos
                                    setDoc(doc(db, "accesos_compartidos", `${emailKey}_${eqDoc.id}`), {
                                        email: uEmail,
                                        mac: eqDoc.id,
                                        owner_email: currentMacOwnerEmail,
                                        activo: true,
                                        creado_el: Date.now()
                                    }, { merge: true }).catch(() => {});
                                    break;
                                }
                            } catch (errSub) {}
                        }
                    } catch (errFall) {
                        console.warn("Aviso fallback cuentas compartidas:", errFall);
                    }
                }
            }

            if (isGuest && !macToConnect) {
                localStorage.removeItem("dosimat_guest_email");
                await signOut(auth).catch(() => {});
                if (authOverlay) authOverlay.style.display = 'flex';
                if (userBar) userBar.style.display = 'none';
                if (lblUserName) lblUserName.style.display = 'none';
                customAlert("Tu acceso compartido ya no está activo o fue revocado por el titular.", "Acceso Revocado");
                return;
            }

            if (!macToConnect) {
                const lastMac = localStorage.getItem('dosimat_last_mac');
                if (lastMac) {
                    currentMac = lastMac;
                    const lblMac = document.getElementById('lblMac');
                    if (lblMac) lblMac.innerText = currentMac;
                } else {
                    currentMac = null;
                    const status = document.getElementById('connectStatus');
                    if (status) status.innerText = "No tienes equipos vinculados ni compartidos. Vincula tu equipo por Bluetooth.";
                    const lblMac = document.getElementById('lblMac');
                    if (lblMac) lblMac.innerText = "-";
                }
            } else {
                currentMac = macToConnect;
                localStorage.setItem('dosimat_last_mac', currentMac);
                connectNube();
                if (isCurrentMacShared) {
                    showToast(`Conectado a equipo compartido (Autorizado por ${currentMacOwnerEmail})`);
                }
            }
        } catch (e) {
            console.error("Error buscando equipos de usuario:", e);
            currentMac = localStorage.getItem('dosimat_last_mac') || null;
        }

        if (typeof resolveAndApplyConnectivityMode === "function") {
            await resolveAndApplyConnectivityMode(user, currentMac);
        }
        if (typeof syncDosimatProClient === "function") syncDosimatProClient();
        if (typeof syncEquipmentLocation === "function" && currentMac) syncEquipmentLocation(currentMac);
        if (typeof updateSubtexto === "function") updateSubtexto();
        if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
    } else {
        if (authOverlay) authOverlay.style.display = 'flex';
        if (userBar) userBar.style.display = 'none';
        if (lblUserName) lblUserName.style.display = 'none';

        if (unsubscribeFirestore) { unsubscribeFirestore(); unsubscribeFirestore = null; }
        if (unsubscribeConfig) { unsubscribeConfig(); unsubscribeConfig = null; }
        if (unsubscribeProgramas) { unsubscribeProgramas(); unsubscribeProgramas = null; }
        if (unsubscribeLogs) { unsubscribeLogs(); unsubscribeLogs = null; }
        if (mqttClient) { try { mqttClient.disconnect(); } catch (e) { } mqttClient = null; }

        setConexionModo("OFFLINE");
        if (typeof syncDosimatProClient === "function") syncDosimatProClient();
    }
});

// === SELECTOR DE MODO DE CONECTIVIDAD DE LA APP (BÁSICO BLE VS AVANZADO WIFI) ===
function setAppConnectivityMode(mode, save = true, showFeedback = true) {
    if (save) {
        localStorage.setItem("dosimat_connectivity_mode", mode);
        if (currentMac) {
            localStorage.setItem(`dosimat_connectivity_mode_${currentMac}`, mode);
            if (typeof db !== "undefined" && db) {
                setDoc(doc(db, "equipos", currentMac), { 
                    connectivity_mode: mode,
                    updatedAt: new Date().toISOString()
                }, { merge: true }).catch(err => console.warn("Error guardando modo en Firestore equipos:", err));
            }
        }
        if (currentUser && currentUser.uid && !currentUser.isAnonymous) {
            localStorage.setItem(`dosimat_connectivity_mode_user_${currentUser.uid}`, mode);
            if (typeof db !== "undefined" && db) {
                setDoc(doc(db, "usuarios", currentUser.uid), { 
                    connectivity_mode: mode,
                    ultima_actualizacion_modo: new Date().toISOString()
                }, { merge: true }).catch(err => console.warn("Error guardando modo en Firestore usuarios:", err));
            }
        }
        if (showFeedback) {
            showToast(mode === "BLE" ? "📱 Modo Local (Solo Bluetooth) activado" : "☁️ Modo Completo (WiFi y Nube) activado");
        }
    }

    const btnBle = document.getElementById('btnModoAppBle');
    const btnWifi = document.getElementById('btnModoAppWifi');
    const badge = document.getElementById('badgeModoAppActual');
    const cardNotif = document.getElementById('cardNotificacionesPush');
    const cardShared = document.getElementById('cardCuentasCompartidas');
    const cardClima = document.getElementById('cardUbicacionClima');
    const cardWifi = document.getElementById('cardConectividadWiFi');
    const panelClima = document.getElementById('panelClimaLocal');

    if (mode === "BLE") {
        if (btnBle) {
            btnBle.style.background = "var(--accent)";
            btnBle.style.color = "#ffffff";
        }
        if (btnWifi) {
            btnWifi.style.background = "transparent";
            btnWifi.style.color = "var(--text-muted)";
        }
        if (badge) {
            badge.innerText = "📱 Modo Local (BLE)";
            badge.style.background = "rgba(2, 132, 199, 0.12)";
            badge.style.color = "var(--accent)";
        }
        if (cardNotif) cardNotif.style.display = "none";
        if (cardShared) cardShared.style.display = "none";
        if (cardClima) cardClima.style.display = "none";
        if (cardWifi) cardWifi.style.display = "none";
        if (panelClima) panelClima.style.display = "none";
    } else {
        if (btnWifi) {
            btnWifi.style.background = "var(--accent)";
            btnWifi.style.color = "#ffffff";
        }
        if (btnBle) {
            btnBle.style.background = "transparent";
            btnBle.style.color = "var(--text-muted)";
        }
        if (badge) {
            badge.innerText = "☁️ Modo Completo (WiFi)";
            badge.style.background = "rgba(16, 185, 129, 0.12)";
            badge.style.color = "#10b981";
        }
        if (cardNotif) cardNotif.style.display = "block";
        if (cardShared) cardShared.style.display = "block";
        if (cardClima) cardClima.style.display = "block";
        if (cardWifi) cardWifi.style.display = "block";
        if (panelClima) panelClima.style.display = "block";
    }

    setConexionModo(modoConexion, globalWifiSSID);
    if (typeof updateSubtexto === "function") updateSubtexto();
}
window.setAppConnectivityMode = setAppConnectivityMode;

async function resolveAndApplyConnectivityMode(user, mac) {
    let mode = null;

    // 1. Prioridad: Preferencia guardada del equipo específico en localStorage
    if (mac) {
        mode = localStorage.getItem(`dosimat_connectivity_mode_${mac}`);
    }

    // 2. Si no está en local y hay Firestore, verificar en /equipos/{mac}
    if (!mode && mac && typeof db !== "undefined" && db) {
        try {
            const eqSnap = await getDoc(doc(db, "equipos", mac));
            if (eqSnap.exists() && eqSnap.data().connectivity_mode) {
                mode = eqSnap.data().connectivity_mode;
                localStorage.setItem(`dosimat_connectivity_mode_${mac}`, mode);
            }
        } catch (e) {
            console.warn("Aviso obteniendo modo de equipo en Firestore:", e);
        }
    }

    // 3. Si no hay modo del equipo, consultar preferencia del usuario
    if (!mode && user && user.uid) {
        mode = localStorage.getItem(`dosimat_connectivity_mode_user_${user.uid}`);
        if (!mode && typeof db !== "undefined" && db && !user.isAnonymous) {
            try {
                const uSnap = await getDoc(doc(db, "usuarios", user.uid));
                if (uSnap.exists() && uSnap.data().connectivity_mode) {
                    mode = uSnap.data().connectivity_mode;
                    localStorage.setItem(`dosimat_connectivity_mode_user_${user.uid}`, mode);
                }
            } catch (e) {
                console.warn("Aviso obteniendo modo de usuario en Firestore:", e);
            }
        }
    }

    // 4. Fallback: Si no tiene modo guardado, por defecto es WIFI_CLOUD
    if (!mode) {
        mode = "WIFI_CLOUD";
    }

    // Aplicar el modo resuelto sin emitir toast emergente
    setAppConnectivityMode(mode, true, false);
}
window.resolveAndApplyConnectivityMode = resolveAndApplyConnectivityMode;

const btnModoAppBle = document.getElementById('btnModoAppBle');
const btnModoAppWifi = document.getElementById('btnModoAppWifi');
if (btnModoAppBle) btnModoAppBle.onclick = () => setAppConnectivityMode("BLE", true, true);
if (btnModoAppWifi) btnModoAppWifi.onclick = () => setAppConnectivityMode("WIFI_CLOUD", true, true);

// === CONEXIÓN NUBE Y MQTT ===
function setConexionModo(modo, ssid = "", msg = "Desconectado") {
    const prevModo = modoConexion;
    modoConexion = modo;
    if (ssid) {
        globalWifiSSID = ssid;
        if (currentMac) localStorage.setItem(`dosimat_wifi_ssid_${currentMac}`, ssid);
        localStorage.setItem("dosimat_wifi_ssid", ssid);
    } else if (!globalWifiSSID && currentMac) {
        globalWifiSSID = localStorage.getItem(`dosimat_wifi_ssid_${currentMac}`) || localStorage.getItem("dosimat_wifi_ssid") || "";
    }

    const isBleOnlyMode = (localStorage.getItem("dosimat_connectivity_mode") === "BLE");

    const badge = document.getElementById('lblConnState') || document.getElementById('badgeConexion');
    if (badge) {
        if (modo === "NUBE") {
            const nombreRed = globalWifiSSID || (currentMac ? (localStorage.getItem(`dosimat_wifi_ssid_${currentMac}`) || localStorage.getItem("dosimat_wifi_ssid")) : "") || "Conectado";
            badge.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle;">wifi</span> <span>${nombreRed}</span>`;
            badge.className = "conn-badge conn-nube";
        } else if (modo === "BLE") {
            badge.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle;">bluetooth</span> <span>BLE Conectado</span>`;
            badge.className = "conn-badge conn-ble";
        } else if (modo === "VERIFICANDO") {
            badge.innerHTML = `<span class="material-symbols-outlined anim-spin" style="font-size: 1rem; vertical-align: middle;">sync</span> <span>${msg || "Verificando enlace..."}</span>`;
            badge.className = "conn-badge conn-verificando";
        } else {
            if (isBleOnlyMode) {
                badge.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle;">bluetooth</span> <span>Modo BLE</span>`;
                badge.className = "conn-badge conn-ble";
            } else {
                badge.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle;">wifi_off</span> <span>${msg}</span>`;
                badge.className = "conn-badge conn-offline";
            }
        }
    }

    if (modo === "OFFLINE") {
        if (typeof renderThermalCardUI === "function") renderThermalCardUI();
        if (typeof renderTempInternaUI === "function") renderTempInternaUI();
    } else if (modo === "NUBE" || modo === "BLE") {
        if (typeof evaluateWeatherThermalBoost === "function") evaluateWeatherThermalBoost();
    }

    if (prevModo !== modo) {
        if (typeof updateSubtexto === "function") updateSubtexto();
        if (typeof actualizarLedVirtual === "function") actualizarLedVirtual();
    }

    if (typeof evaluarAlertasSistema === "function") {
        evaluarAlertasSistema();
    }

    // Reenviar sincronización pendiente de recarga al hardware cuando el canal esté operativo
    if (currentMac && localStorage.getItem(`dosimat_pending_hw_refill_${currentMac}`) === "1") {
        const canSendMqtt = (modo === "NUBE" && typeof mqttClient !== "undefined" && mqttClient && mqttClient.isConnected());
        const canSendBle = (modo === "BLE" && typeof rxCharacteristic !== "undefined" && rxCharacteristic);
        if (canSendMqtt || canSendBle) {
            localStorage.removeItem(`dosimat_pending_hw_refill_${currentMac}`);
            try {
                const bTotal = Math.max(1, bidonConfig.totalBidones || 1);
                const dosisL = bidonConfig.dosisLitros || 2.0;
                const lBase = (bidonConfig.litrosBase !== undefined) ? bidonConfig.litrosBase : (bTotal * 27.0);
                const aDias = parseInt(bidonConfig.alertaMinDias) || 5;
                const aLitrosTotal = (bidonConfig.alertaMinLitros !== undefined) ? parseFloat(bidonConfig.alertaMinLitros) : 4.0;
                sendCommand({
                    comando: "SET_BIDON_CONFIG",
                    totalBidones: bTotal,
                    dosisLitros: dosisL,
                    litrosBase: lBase,
                    alertaMinDias: aDias,
                    alertaMinLitros: aLitrosTotal,
                    dosis_acumuladas: 0.0
                }, true);
                sendCommand({ comando: "RESET_CONTADOR_DOSIS" }, true);
                console.log(`[Auto-Refill] Sincronización pendiente enviada al hardware (${currentMac}) vía ${modo}.`);
            } catch (e) { }
        }
    }
}

function formatLogDate(ts) {
    if (typeof ts === 'string') {
        if (ts.includes("-") && ts.includes("/")) return ts;
        ts = Number(ts) || Date.now();
    }

    if (ts && typeof ts.toMillis === 'function') ts = ts.toMillis();
    else if (ts && typeof ts.seconds === 'number') ts = ts.seconds * 1000;
    if (!ts || isNaN(ts)) ts = Date.now();

    let isEsp32Epoch = false;

    // ESP32 returns seconds since 2000 (epoch 946684800 in JS Unix). 
    // Si ts es menor a 1500000000, asumimos que es el epoch del ESP32 o Unix en segundos.
    if (ts < 2000000000) {
        // Si el timestamp es muy pequeño, asumimos que es desde 2000 y ya está en hora local del equipo
        if (ts < 1000000000) {
            ts = (ts + 946684800) * 1000;
            isEsp32Epoch = true;
        } else {
            // Es unix en segundos
            ts = ts * 1000;
        }
    }

    let d = new Date(ts);
    if (isNaN(d.getTime()) || d.getFullYear() < 2000) {
        d = new Date();
        isEsp32Epoch = false;
    }

    let dd, mm, aa, hh, min, ss;
    if (isEsp32Epoch) {
        dd = String(d.getUTCDate()).padStart(2, '0');
        mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        aa = String(d.getUTCFullYear()).slice(-2);
        hh = String(d.getUTCHours()).padStart(2, '0');
        min = String(d.getUTCMinutes()).padStart(2, '0');
        ss = String(d.getUTCSeconds()).padStart(2, '0');
    } else {
        dd = String(d.getDate()).padStart(2, '0');
        mm = String(d.getMonth() + 1).padStart(2, '0');
        aa = String(d.getFullYear()).slice(-2);
        hh = String(d.getHours()).padStart(2, '0');
        min = String(d.getMinutes()).padStart(2, '0');
        ss = String(d.getSeconds()).padStart(2, '0');
    }

    return `${dd}/${mm}/${aa} - ${hh}:${min}:${ss}`;
}

function escapeHtml(str) {
    if (!str) return "";
    return String(str).replace(/[&<>"']/g, m => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[m]));
}

let currentLogsCache = [];

function parseLogDetails(logItem) {
    let rawMsg = "";
    let ts = 0;
    let tipo = "";

    if (typeof logItem === 'string') {
        rawMsg = logItem;
    } else if (logItem && typeof logItem === 'object') {
        rawMsg = logItem.msg || logItem.mensaje || logItem.log || logItem.tipo || JSON.stringify(logItem);
        ts = logItem.ts || logItem.timestamp || 0;
        tipo = String(logItem.tipo || "").toLowerCase();
    }

    let timeStr = "";
    let titleStr = rawMsg;

    // Si viene en formato "31/08/26 - 11:05:01 - Dosis no realizada: Bomba apagada"
    const parts = rawMsg.split(" - ");
    if (parts.length >= 3 && parts[0].includes("/")) {
        timeStr = `${parts[0]} - ${parts[1]}`;
        titleStr = parts.slice(2).join(" - ");
    } else if (parts.length === 2 && parts[0].includes("/")) {
        timeStr = parts[0];
        titleStr = parts[1];
    } else {
        timeStr = formatLogDate(ts || Date.now());
        titleStr = rawMsg;
    }

    const lowTitle = titleStr.toLowerCase();
    let iconName = "info";
    let iconClass = "system";

    if (tipo === "warning" || lowTitle.includes("bomba apagada") || lowTitle.includes("no realizada") || lowTitle.includes("detenido") || lowTitle.includes("error")) {
        iconName = "warning";
        iconClass = "warning";
    } else if (tipo === "dosis_ok" || lowTitle.includes("dosis completada") || lowTitle.includes("dosis finalizada") || lowTitle.includes("dosis automática") || lowTitle.includes("dosis manual") || lowTitle.includes("dosificando")) {
        iconName = "water_drop";
        iconClass = "dosis";
    } else if (lowTitle.includes("pausa") || lowTitle.includes("mantenimiento")) {
        iconName = "pause_circle";
        iconClass = "pausa";
    } else if (lowTitle.includes("reinicio") || lowTitle.includes("iniciado")) {
        iconName = "restart_alt";
        iconClass = "system";
    } else if (lowTitle.includes("temperatura") || lowTitle.includes("refuerzo")) {
        iconName = "device_thermostat";
        iconClass = "temp";
    }

    return {
        title: titleStr,
        time: timeStr,
        icon: iconName,
        iconClass: iconClass
    };
}

function createLogCardElement(parsed) {
    const card = document.createElement('div');
    card.className = "event-card";
    card.innerHTML = `
        <div class="event-icon-box ${parsed.iconClass}">
            <span class="material-symbols-outlined">${parsed.icon}</span>
        </div>
        <div class="event-body">
            <div class="event-main-text">${escapeHtml(parsed.title)}</div>
            <div class="event-sub-text">${escapeHtml(parsed.time)}</div>
        </div>
    `;
    return card;
}

function appendLogToTerminal(logData) {
    const container = document.getElementById('logsCardsContainer');
    const term = document.getElementById('logsTerminal');

    const logObj = (typeof logData === 'object') ? logData : { msg: String(logData), ts: Date.now() };
    currentLogsCache.unshift(logObj);
    if (currentLogsCache.length > 50) currentLogsCache.pop();
    calcularDosis15Dias(currentLogsCache);

    if (container) {
        const emptyEl = container.querySelector('.historial-empty');
        if (emptyEl) container.innerHTML = "";

        const parsed = parseLogDetails(logObj);
        const cardEl = createLogCardElement(parsed);
        container.insertBefore(cardEl, container.firstChild);

        while (container.children.length > 30) {
            container.removeChild(container.lastChild);
        }
    }

    if (term) {
        const rawMsg = logObj.msg || logObj.mensaje || logObj.tipo || String(logData);
        term.innerText = `${rawMsg}\n` + term.innerText;
    }
    if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
}

function extractLogTimestampMs(item) {
    if (!item) return 0;
    let ts = 0;
    let msg = "";

    if (typeof item === 'string') {
        msg = item;
    } else if (typeof item === 'object') {
        ts = item.ts || item.timestamp || 0;
        if (ts && typeof ts.toMillis === 'function') {
            ts = ts.toMillis();
        } else if (ts && typeof ts.seconds === 'number') {
            ts = ts.seconds * 1000;
        } else if (typeof ts === 'string' && !isNaN(Number(ts))) {
            ts = Number(ts);
        } else if (typeof ts === 'string' && ts.includes('T')) {
            const parsedIso = new Date(ts).getTime();
            if (!isNaN(parsedIso) && parsedIso > 0) ts = parsedIso;
        }

        // Si es timestamp en segundos (ej: 1725270000 o Y2K epoch)
        if (typeof ts === 'number' && ts > 0 && ts < 20000000000) {
            if (ts < 1000000000) {
                ts = (ts + 946684800) * 1000;
            } else {
                ts = ts * 1000;
            }
        }

        msg = item.msg || item.mensaje || item.tipo || "";
    }

    // Si aún no tenemos ts válido en milisegundos, parsear desde texto "DD/MM/YY - HH:MM:SS" o "DD/MM/YYYY"
    if (!ts || isNaN(ts) || ts < 1000000000000) {
        try {
            const parts = msg.split(" - ");
            if (parts.length >= 2 && parts[0].includes("/")) {
                const dateParts = parts[0].trim().split("/");
                const timeParts = parts[1].trim().split(":");
                if (dateParts.length === 3 && timeParts.length >= 2) {
                    let year = parseInt(dateParts[2], 10);
                    if (year < 100) year += 2000;
                    const d = new Date(
                        year,
                        parseInt(dateParts[1], 10) - 1,
                        parseInt(dateParts[0], 10),
                        parseInt(timeParts[0], 10),
                        parseInt(timeParts[1], 10),
                        parseInt(timeParts[2] || 0, 10)
                    );
                    const parsedMs = d.getTime();
                    if (!isNaN(parsedMs) && parsedMs > 0) ts = parsedMs;
                }
            }
        } catch(e) {}
    }

    return (ts && !isNaN(ts) && ts > 1000000000000) ? ts : 0;
}

function isDosisExitosaLog(item) {
    let msg = "";
    let tipo = "";
    if (typeof item === 'string') {
        msg = item.toLowerCase();
    } else if (item && typeof item === 'object') {
        msg = (item.msg || item.mensaje || item.tipo || "").toLowerCase();
        tipo = String(item.tipo || "").toLowerCase();
    }
    return (
        tipo === "dosis_ok" ||
        msg.includes("dosis completada") ||
        msg.includes("dosis finalizada") ||
        (
            (msg.includes("dosis automática") || msg.includes("dosis manual") || msg.includes("dosificando") || msg.includes("dosis")) &&
            !msg.includes("no realizada") &&
            !msg.includes("bomba apagada") &&
            !msg.includes("detenido") &&
            !msg.includes("salteada") &&
            !msg.includes("pausada") &&
            !msg.includes("anulada") &&
            !msg.includes("suspendida") &&
            !msg.includes("cancelada") &&
            !msg.includes("error")
        )
    );
}

let hardwareDosis15Cache = { n: 0, r: 0, valid: false };
let historialDosisDedicado = [];
let unsubscribeHistorialDosis = null;

function registrarDosisEnHistorialDedicado(item) {
    if (!item) return;
    const now = Date.now();
    let ts = extractLogTimestampMs(item) || now;
    let isRef = false;
    let msg = "";

    if (typeof item === 'string') {
        msg = item;
    } else if (item && typeof item === 'object') {
        msg = item.msg || item.mensaje || item.tipo || "";
        if (item.refuerzo === true || item.refuerzo === 1 || item.refuerzo === "1" || item.refuerzo === "true") isRef = true;
    }

    const msgLower = msg.toLowerCase();
    if (isRef || msgLower.includes("refuerzo activo") || msgLower.includes("refuerzo: si") || msgLower.includes("con refuerzo") || msgLower.includes("refuerzo")) {
        isRef = true;
    }

    const minuteBucket = Math.floor(ts / 60000);
    const dosisId = `dosis_${minuteBucket}`;

    const dosisRecord = {
        id: dosisId,
        timestamp: ts,
        fecha: formatLogDate(ts) || new Date(ts).toLocaleString('es-AR'),
        refuerzo: isRef,
        tipo: isRef ? "refuerzo" : "normal"
    };

    const exists = historialDosisDedicado.some(d => d.id === dosisId || Math.abs((d.timestamp || 0) - ts) < 30000);
    if (!exists) {
        historialDosisDedicado.push(dosisRecord);
        if (currentMac) {
            localStorage.setItem(`dosimat_historial_dosis_${currentMac}`, JSON.stringify(historialDosisDedicado));
        }
        if (currentMac && modoConexion !== "BLE" && typeof db !== "undefined") {
            try {
                const docRef = doc(db, "equipos", currentMac, "historial_dosis", dosisId);
                setDoc(docRef, dosisRecord, { merge: true }).catch(err => console.warn("Error guardando dosis en cloud:", err));
            } catch(e){}
        }
    }
}

function listenToHistorialDosis() {
    if (unsubscribeHistorialDosis) {
        unsubscribeHistorialDosis();
        unsubscribeHistorialDosis = null;
    }
    if (!currentMac) return;

    try {
        const localSaved = localStorage.getItem(`dosimat_historial_dosis_${currentMac}`);
        if (localSaved) {
            historialDosisDedicado = JSON.parse(localSaved) || [];
            actualizarMetricasDosis15Dias();
        }
    } catch(e){}

    if (modoConexion === "BLE" || typeof db === "undefined") return;

    try {
        const q = query(collection(db, "equipos", currentMac, "historial_dosis"), orderBy("timestamp", "desc"), limit(100));
        unsubscribeHistorialDosis = onSnapshot(q, (snap) => {
            if (!snap.empty) {
                const cloudRecords = [];
                snap.forEach(docSnap => {
                    cloudRecords.push(docSnap.data());
                });
                historialDosisDedicado = cloudRecords;
                localStorage.setItem(`dosimat_historial_dosis_${currentMac}`, JSON.stringify(historialDosisDedicado));
                actualizarMetricasDosis15Dias();
            }
        }, (err) => {
            console.warn("Snapshot historial_dosis:", err.message);
        });
    } catch(e) {
        console.warn("Error escuchando historial_dosis:", e);
    }
}

function actualizarMetricasDosis15Dias() {
    const valDosisNormales = document.getElementById('valDosisNormales');
    const valDosisRefuerzo = document.getElementById('valDosisRefuerzo');
    if (!valDosisNormales || !valDosisRefuerzo) return;

    if (hardwareDosis15Cache.valid) {
        valDosisNormales.innerText = hardwareDosis15Cache.n;
        valDosisRefuerzo.innerText = hardwareDosis15Cache.r;
        return;
    }

    const limitMs = 15 * 24 * 60 * 60 * 1000; // 15 días
    const now = Date.now();
    let normCount = 0;
    let refCount = 0;

    historialDosisDedicado.forEach(item => {
        let ts = item.timestamp || (item.ts ? item.ts * 1000 : now);
        if (ts && typeof ts.toMillis === 'function') ts = ts.toMillis();
        else if (ts && typeof ts.seconds === 'number') ts = ts.seconds * 1000;

        if (now - ts <= limitMs && now >= ts - 86400000) {
            if (item.refuerzo === true || item.tipo === "refuerzo" || item.refuerzo === 1 || item.refuerzo === "1") {
                refCount++;
            } else {
                normCount++;
            }
        }
    });

    valDosisNormales.innerText = normCount;
    valDosisRefuerzo.innerText = refCount;
}

function calcularDosis15Dias(logs) {
    if (logs && Array.isArray(logs)) {
        logs.forEach(item => {
            if (isDosisExitosaLog(item)) {
                registrarDosisEnHistorialDedicado(item);
            }
        });
    }
    actualizarMetricasDosis15Dias();
}

function renderLogsList(logs) {
    const container = document.getElementById('logsCardsContainer');
    const term = document.getElementById('logsTerminal');
    if (!logs || !Array.isArray(logs)) return;

    // Ordenar con el evento más reciente primero (arriba)
    const sortedLogs = [...logs].sort((a, b) => {
        const tsA = extractLogTimestampMs(a);
        const tsB = extractLogTimestampMs(b);
        return tsB - tsA;
    });

    currentLogsCache = [...sortedLogs];
    calcularDosis15Dias(currentLogsCache);

    if (container) {
        container.innerHTML = "";
        if (sortedLogs.length === 0) {
            container.innerHTML = `
                <div class="historial-empty">
                    <span class="material-symbols-outlined">receipt_long</span>
                    <div>No hay registros recientes.</div>
                </div>
            `;
            return;
        }

        sortedLogs.slice(0, 30).forEach(item => {
            const parsed = parseLogDetails(item);
            const cardEl = createLogCardElement(parsed);
            container.appendChild(cardEl);
        });
    }

    if (term) {
        term.innerText = sortedLogs.map(item => typeof item === 'string' ? item : (item.msg || JSON.stringify(item))).join('\n');
    }
    if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
}

let lastNotifiedAlerts = {};

function dispararNotificacionLocal(titulo, cuerpo, id) {
    // Disparar push de sugerencia meteorológica a ntfy (con control anti-spam diario)
    if (id === "alerta_clima_calor" || id === "alerta_clima_lluvia") {
        if (lastNotifiedAlerts[id] && Date.now() - lastNotifiedAlerts[id] < 10 * 60 * 1000) {
            return;
        }
        lastNotifiedAlerts[id] = Date.now();

        const chkNotifClima = document.getElementById('chkNotifClimaAlerta');
        const notifClimaHabilitada = chkNotifClima ? chkNotifClima.checked : true;
        const todayStr = new Date().toISOString().split('T')[0];
        const lastWeatherPushKey = `dosimat_last_weather_push_${id}`;
        
        if (notifClimaHabilitada && localStorage.getItem(lastWeatherPushKey) !== todayStr) {
            localStorage.setItem(lastWeatherPushKey, todayStr);
            const tag = id === "alerta_clima_calor" ? "sunny" : "thunderstorm";
            if (typeof enviarNotificacionPushNtfy === "function") {
                enviarNotificacionPushNtfy(titulo, cuerpo, tag, "default");
            }
        }
    }
}

function navigateToTab(targetName) {
    const navBtn = document.querySelector(`nav [data-target="${targetName}"]`);
    if (navBtn && typeof switchTab === "function") {
        switchTab(navBtn, targetName);
    }
}

function ejecutarReintentoNube() {
    window.isReintentandoConexionNube = true;
    window.falloReintentoNube = false;
    showToast("Reintentando conexión con la Nube...");
    connectNube();
    if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();

    let intento = 0;
    const interval = setInterval(() => {
        intento++;
        if (modoConexion === "NUBE") {
            clearInterval(interval);
            window.isReintentandoConexionNube = false;
            window.falloReintentoNube = false;
            showToast("¡Equipo conectado a la Nube!");
            evaluarAlertasSistema();
            return;
        }

        if (intento >= 5) { // ~15 segundos
            clearInterval(interval);
            window.isReintentandoConexionNube = false;
            if (modoConexion !== "NUBE") {
                window.falloReintentoNube = true;
            }
            evaluarAlertasSistema();
        }
    }, 3000);
}

function ignorarAlertaSesion(alertId) {
    try {
        const ignored = JSON.parse(sessionStorage.getItem("dosimat_ignored_alerts") || "[]");
        if (!ignored.includes(alertId)) {
            ignored.push(alertId);
            sessionStorage.setItem("dosimat_ignored_alerts", JSON.stringify(ignored));
        }
    } catch(e) {}
    evaluarAlertasSistema();
    showToast("Sugerencia descartada por esta sesión.");
}

function estaAlertaIgnoradaSesion(alertId) {
    try {
        const ignored = JSON.parse(sessionStorage.getItem("dosimat_ignored_alerts") || "[]");
        return Array.isArray(ignored) && ignored.includes(alertId);
    } catch(e) {
        return false;
    }
}

function evaluarAlertasSistema() {
    const container = document.getElementById('systemAlertsContainer');
    if (!container) return;

    if (!currentMac) {
        container.style.display = "none";
        container.innerHTML = "";
        return;
    }

    const alerts = [];

    // 0. ALERTA EQUIPO OFFLINE (Desconectado de la Nube)
    const isBleOnlyMode = (localStorage.getItem("dosimat_connectivity_mode") === "BLE");
    const isBleConnected = (modoConexion === "BLE" && typeof bleDevice !== "undefined" && bleDevice && bleDevice.gatt && bleDevice.gatt.connected);
    if (!isBleConnected && modoConexion !== "NUBE" && modoConexion !== "VERIFICANDO" && !isBleOnlyMode) {
        const ssidGuardado = globalWifiSSID || (document.getElementById('inpWifiSsid') ? document.getElementById('inpWifiSsid').value.trim() : "");
        const hayCredenciales = Boolean(ssidGuardado);

        if (window.isReintentandoConexionNube) {
            alerts.push({
                id: "alerta_equipo_reintentando",
                type: "warning",
                icon: "sync",
                title: "Verificando enlace Nube...",
                desc: "Consultando respuesta del dosificador en Internet. Aguardá unos segundos.",
                btnText: "Conectar BLE",
                action: () => {
                    const btnBLE = document.getElementById('btnShowConnectBLE');
                    if (btnBLE) btnBLE.click();
                },
                notifTitle: "Dosimat Offline",
                notifBody: "Verificando conexión con el equipo..."
            });
        } else if (window.falloReintentoNube) {
            alerts.push({
                id: "alerta_equipo_fallo_nube",
                type: "danger",
                icon: "wifi_off",
                title: "Dosificador Offline en Nube",
                desc: "No se pudo conectar por Internet. Te sugerimos acercarte al equipo y conectarte por Bluetooth (BLE).",
                btnText: "Conectar BLE",
                action: () => {
                    const btnBLE = document.getElementById('btnShowConnectBLE');
                    if (btnBLE) btnBLE.click();
                },
                notifTitle: "Dosimat Offline",
                notifBody: "El equipo no respondió en la Nube. Conéctate por Bluetooth para gestionarlo."
            });
        } else if (hayCredenciales) {
            alerts.push({
                id: "alerta_equipo_offline_con_wifi",
                type: "danger",
                icon: "wifi_off",
                title: "Equipo Offline (Sin Conexión Nube)",
                desc: `El dosificador no responde en la Nube (${ssidGuardado}). Podés reintentar el enlace o conectarte por Bluetooth directamente.`,
                btnText: "Reintentar",
                secondaryBtnText: "Conectar BLE",
                action: () => {
                    ejecutarReintentoNube();
                },
                secondaryAction: () => {
                    const btnBLE = document.getElementById('btnShowConnectBLE');
                    if (btnBLE) btnBLE.click();
                },
                notifTitle: "Dosimat Offline",
                notifBody: "El equipo está offline en la Nube. Reintenta la conexión o conecta por BLE."
            });
        } else {
            alerts.push({
                id: "alerta_equipo_offline_sin_wifi",
                type: "warning",
                icon: "bluetooth_searching",
                title: "Equipo Offline (Sin WiFi)",
                desc: "El dosificador no está conectado a Internet. Conectate por Bluetooth para controlarlo y configurar tu WiFi.",
                btnText: "Conectar BLE",
                action: () => {
                    const btnBLE = document.getElementById('btnShowConnectBLE');
                    if (btnBLE) btnBLE.click();
                },
                notifTitle: "Dosimat Offline",
                notifBody: "Conéctate por Bluetooth para configurar tu red WiFi."
            });
        }
    }

    // 1. Sin dosificación programada (comprueba todos los programas de 1 a 10)
    if (lastProgramasData) {
        let hayProgramasActivos = false;
        for (let i = 1; i <= 10; i++) {
            const dur = lastProgramasData[`PR${i}_duracion_min`];
            const dos = lastProgramasData[`PR${i}_dosifica`];
            const dias = lastProgramasData[`PR${i}_dias`];
            const hasDays = (Array.isArray(dias) && dias.length > 0) || (typeof dias === 'string' && dias.length > 0);
            if (dur > 0 && dos && hasDays) {
                hayProgramasActivos = true;
                break;
            }
        }
        if (!hayProgramasActivos) {
            alerts.push({
                id: "sin_cronograma",
                type: "warning",
                icon: "event_busy",
                title: "Sin dosificación programada",
                desc: "No hay programas de dosificación configurados. Tu piscina no recibirá cloro.",
                btnText: "Configurar",
                action: () => navigateToTab("programacion"),
                notifTitle: "Dosimat",
                notifBody: "No hay programas de cloro activos. Tu piscina no está recibiendo cloro."
            });
        }
    }

    // 2. Modo Pausa / Mantenimiento activo
    if (globalEstadoDosificador === "PAUSA" || globalEstadoDosificador === "MANTENIMIENTO" || (typeof isPausaActiva !== "undefined" && isPausaActiva)) {
        alerts.push({
            id: "modo_pausa",
            type: "warning",
            icon: "pause_circle",
            title: "Modo Pausa Activo",
            desc: "El dosificador está detenido manualmente. No se ejecutarán dosis automáticas.",
            btnText: "Reanudar",
            action: async () => {
                if (typeof togglePausa === "function") togglePausa();
            },
            notifTitle: "Dosimat",
            notifBody: "El equipo está en Pausa. Recuerda reanudarlo para proteger la piscina."
        });
    }

    // 3. Más de 24h sin dosificar
    let ultimaDosisExitosaTs = 0;
    if (Array.isArray(currentLogsCache) && currentLogsCache.length > 0) {
        for (const item of currentLogsCache) {
            if (isDosisExitosaLog(item)) {
                const ts = extractLogTimestampMs(item);
                if (ts > ultimaDosisExitosaTs) {
                    ultimaDosisExitosaTs = ts;
                }
            }
        }
    }

    const now = Date.now();
    if (ultimaDosisExitosaTs > 0 && (now - ultimaDosisExitosaTs) > 24 * 60 * 60 * 1000) {
        alerts.push({
            id: "sin_dosis_24h",
            type: "danger",
            icon: "warning",
            title: "Atención: +24h sin dosificar",
            desc: "Han pasado más de 24 horas desde la última dosis de cloro exitosa.",
            btnText: "Dosificar Ahora",
            action: async () => {
                if (typeof iniciarDosisManual === "function") iniciarDosisManual();
            },
            notifTitle: "Dosimat Alerta",
            notifBody: "Han pasado más de 24h sin aplicar cloro en tu piscina."
        });
    }

    // 4. Último log: Dosis no realizada por bomba apagada
    if (globalUltWarn && (globalUltWarn.includes("Bomba apagada") || globalUltWarn.includes("Dosis no realizada") || globalUltWarn.includes("Ciclo detenido"))) {
        alerts.push({
            id: "dosis_fallida_bomba",
            type: "warning",
            icon: "power_off",
            title: "Dosis no realizada: Bomba apagada",
            desc: "El dosificador intentó dosificar pero la bomba de filtrado estaba apagada.",
            btnText: "Ver Historial",
            action: () => navigateToTab("logs"),
            notifTitle: "Dosimat",
            notifBody: "Dosis no realizada. La bomba de filtrado estaba apagada."
        });
    }

    // 5. Refuerzo por Temperatura Activo (SOLO si se activó automáticamente por sensor de temperatura)
    const isRefuerzoOn = (typeof globalRefuerzo !== "undefined" && (globalRefuerzo === 1 || globalRefuerzo === true || globalRefuerzo === "1"));
    const isTempBoostActive = (typeof globalTempComp !== "undefined" && globalTempComp && typeof globalTemp !== "undefined" && globalTemp !== null && globalTemp >= 29.0);

    if (isTempBoostActive && !isRefuerzoOn) {
        alerts.push({
            id: "refuerzo_temp",
            type: "info",
            icon: "thermostat",
            title: "Refuerzo por Índice Térmico Activo",
            desc: `El índice térmico promedio de 5 días (${globalTemp.toFixed(1)}°C) superó el umbral. Se aplicará automáticamente una dosis con refuerzo.`,
            btnText: "Ver Ajustes",
            action: () => navigateToTab("configuracion"),
            notifTitle: "Dosimat",
            notifBody: "Ajuste automático por índice térmico elevado activo."
        });
    }

    // 6. Sugerencias Inteligentes de Clima (Calor Intenso o Tormentas pronosticadas)
    const chkWeather = document.getElementById('chkWeatherAlerts');
    const weatherAlertsEnabled = chkWeather ? chkWeather.checked : true;

    if (weatherAlertsEnabled && currentWeatherData && currentWeatherData.daily && !isRefuerzoOn) {
        const todayIdx = (currentWeatherData.todayIndex !== undefined) ? currentWeatherData.todayIndex : 0;
        const todayMax = currentWeatherData.daily.temperature_2m_max ? (currentWeatherData.daily.temperature_2m_max[todayIdx] ?? 0) : 0;
        const todayRainProb = currentWeatherData.daily.precipitation_probability_max ? (currentWeatherData.daily.precipitation_probability_max[todayIdx] ?? 0) : 0;
        const todayRainMm = currentWeatherData.daily.precipitation_sum ? (currentWeatherData.daily.precipitation_sum[todayIdx] ?? 0) : 0;

        if (todayMax >= 30) {
            alerts.push({
                id: "alerta_clima_calor",
                type: "warning",
                icon: "sunny",
                title: "Sugerencia Meteorológica: Calor Intenso",
                desc: `Se pronostican temperaturas de hasta ${Math.round(todayMax)}°C. Se sugiere activar el refuerzo de cloro para evitar algas.`,
                btnText: "Activar Refuerzo",
                secondaryBtnText: "Ignorar",
                action: () => {
                    const pRef = document.getElementById('panelRefuerzo');
                    if (pRef) pRef.click();
                    else sendCommand({ comando: "SET_REFUERZO", valor: 1 });
                },
                secondaryAction: () => {
                    ignorarAlertaSesion("alerta_clima_calor");
                },
                notifTitle: "Dosimat Clima",
                notifBody: `Calor intenso pronosticado (${Math.round(todayMax)}°C). Sugerencia: Reforzar dosis de cloro.`
            });
        } else if (todayRainProb >= 60 || todayRainMm >= 10) {
            alerts.push({
                id: "alerta_clima_lluvia",
                type: "warning",
                icon: "thunderstorm",
                title: "Sugerencia Meteorológica: Lluvias Fuertes",
                desc: `Se pronostican precipitaciones (${todayRainProb}% prob. · ${todayRainMm}mm). El agua de lluvia alterará el balance de cloro.`,
                btnText: "Activar Refuerzo",
                secondaryBtnText: "Ignorar",
                action: () => {
                    const pRef = document.getElementById('panelRefuerzo');
                    if (pRef) pRef.click();
                    else sendCommand({ comando: "SET_REFUERZO", valor: 1 });
                },
                secondaryAction: () => {
                    ignorarAlertaSesion("alerta_clima_lluvia");
                },
                notifTitle: "Dosimat Clima",
                notifBody: `Lluvias intensas previstas (${todayRainProb}% prob). Sugerencia: Reforzar dosis de cloro.`
            });
        }
    }

    // 7. Alerta de Nivel de Cloro Bajo en el Bidón
    if (typeof calcularNivelBidonActual === "function") {
        const nivel = calcularNivelBidonActual();
        const restantes = nivel.litrosRestantes;
        const percent = Math.round((nivel.litrosPorBidon / 27.0) * 100);

        let totalDosisPorSemana = 0;
        try {
            const progs = (typeof obtenerListaProgramas === "function") ? obtenerListaProgramas() : [];
            progs.forEach(p => {
                if (p.dosifica && p.duracion > 0 && p.dias) {
                    totalDosisPorSemana += (p.dias.length || 0);
                }
            });
        } catch(e) {}
        const dosisPorDia = totalDosisPorSemana > 0 ? (totalDosisPorSemana / 7.0) : 1.0;
        const consumoDiarioLitros = dosisPorDia * (bidonConfig.dosisLitros || 2.0);
        const diasEstimados = (consumoDiarioLitros > 0) ? Math.round(restantes / consumoDiarioLitros) : 0;

        const umbralLitros = parseFloat(bidonConfig.alertaMinLitros) || 4.0;
        const umbralDias = parseInt(bidonConfig.alertaMinDias) || 5;

        if (restantes <= umbralLitros || (diasEstimados > 0 && diasEstimados <= umbralDias) || percent <= 15) {
            alerts.push({
                id: "alerta_bidon_bajo",
                type: "danger",
                icon: "water_bottle",
                title: "Nivel de Cloro Bajo en el Bidón",
                desc: `Quedan aproximadamente ${restantes.toFixed(1)} Litros (${percent}% · ~${diasEstimados} días de autonomía).`,
                btnText: "Solicitar Cloro",
                action: () => {
                    const btnSol = document.getElementById('btnOpenModalSolicitarCloro');
                    if (btnSol) btnSol.click();
                },
                notifTitle: "Dosimat: Cloro Bajo",
                notifBody: `Nivel de cloro bajo (${restantes.toFixed(1)}L restantes · ~${diasEstimados} días). Se recomienda solicitar reposición.`
            });
        }
    }

    // Filtrar alertas ignoradas en esta sesión
    const activeAlerts = alerts.filter(item => !estaAlertaIgnoradaSesion(item.id));

    // Renderizar
    if (activeAlerts.length === 0) {
        container.style.display = "none";
        container.innerHTML = "";
        return;
    }

    container.innerHTML = "";
    container.style.display = "block";

    activeAlerts.forEach(item => {
        dispararNotificacionLocal(item.notifTitle, item.notifBody, item.id);

        const card = document.createElement('div');
        card.className = `system-alert-card ${item.type}`;
        
        let buttonsHtml = `<button class="system-alert-btn main-btn">${escapeHtml(item.btnText)}</button>`;
        if (item.secondaryBtnText) {
            buttonsHtml = `
                <div style="display: flex; gap: 0.35rem; flex-wrap: wrap; justify-content: flex-end;">
                    <button class="system-alert-btn main-btn">${escapeHtml(item.btnText)}</button>
                    <button class="system-alert-btn sec-btn" style="background: rgba(255,255,255,0.15); color: var(--text-main); border: 1px solid var(--card-border);">${escapeHtml(item.secondaryBtnText)}</button>
                </div>
            `;
        }

        card.innerHTML = `
            <div class="system-alert-icon">
                <span class="material-symbols-outlined">${item.icon}</span>
            </div>
            <div class="system-alert-content">
                <div class="system-alert-title">${escapeHtml(item.title)}</div>
                <div class="system-alert-desc">${escapeHtml(item.desc)}</div>
            </div>
            ${buttonsHtml}
        `;
        const btnMain = card.querySelector('.main-btn');
        if (btnMain && item.action) btnMain.onclick = item.action;
        const btnSec = card.querySelector('.sec-btn');
        if (btnSec && item.secondaryAction) btnSec.onclick = item.secondaryAction;
        container.appendChild(card);
    });
}

function listenLogsCollection() {
    listenToHistorialDosis();
    if (unsubscribeLogs) {
        unsubscribeLogs();
        unsubscribeLogs = null;
    }
    if (!currentMac) return;
    if (modoConexion === "BLE") {
        return;
    }

    try {
        const q = query(collection(db, "equipos", currentMac, "logs"), orderBy("timestamp", "desc"), limit(100));
        unsubscribeLogs = onSnapshot(q, (snap) => {
            const term = document.getElementById('logsTerminal');
            if (snap.empty) return;
            let logsArr = [];
            let rawDocs = [];
            snap.forEach(docSnap => {
                const data = docSnap.data();
                rawDocs.push(data);

                let ts = data.ts || data.timestamp || Date.now();
                if (ts && typeof ts.toMillis === 'function') ts = ts.toMillis();
                else if (ts && typeof ts.seconds === 'number') ts = ts.seconds * 1000;

                const msg = data.mensaje || data.msg || data.log || JSON.stringify(data);
                if (msg.includes(" - ") && msg.split(" - ").length >= 2 && msg.includes("/")) {
                    logsArr.push(msg);
                } else {
                    const pfx = formatLogDate(ts);
                    logsArr.push(pfx ? `${pfx} - ${msg}` : msg);
                }
            });
            calcularDosis15Dias(rawDocs);
            if (term) term.innerText = logsArr.slice(0, 20).join('\n');

            if (rawDocs.length > 0 && globalEstadoDosificador === "IDLE") {
                const firstItem = rawDocs[0];
                const msg = typeof firstItem === 'string' ? firstItem : (firstItem.msg || firstItem.mensaje || firstItem.log || "");
                if (msg.includes("Dosis no realizada") || msg.includes("Ciclo detenido") || msg.includes("Bomba apagada") || msg.includes("bomba apagada")) {
                    let cleanMsg = msg;
                    if (cleanMsg.includes(" - ") && cleanMsg.split(" - ").length >= 2 && cleanMsg.includes("/")) {
                        cleanMsg = cleanMsg.split(" - ").slice(1).join(" - ");
                    }
                    globalUltWarn = cleanMsg;
                    updateSubtexto();
                }
            }
        }, (err) => {
            console.warn("Snapshot logs:", err.message);
        });
    } catch (e) {
        console.warn("Error buscando colección de logs:", e);
    }
}

function connectNube() {
    if (!currentMac) return;

    const lblMac = document.getElementById('lblMac');
    if (lblMac) lblMac.innerText = currentMac;
    if (typeof updateEquipoInfoAyuda === "function") updateEquipoInfoAyuda(currentMac);

    const isBleOnlyMode = (localStorage.getItem("dosimat_connectivity_mode") === "BLE");
    if (isBleOnlyMode) return;

    if (nubeHandshakeTimeout) {
        clearTimeout(nubeHandshakeTimeout);
        nubeHandshakeTimeout = null;
    }

    if (modoConexion !== "BLE") {
        setConexionModo("VERIFICANDO", globalWifiSSID, "Verificando enlace...");
    }

    nubeHandshakeTimeout = setTimeout(() => {
        if (modoConexion === "VERIFICANDO") {
            console.log("Tiempo de espera agotado sin telemetría viva. Marcando OFFLINE.");
            setConexionModo("OFFLINE", globalWifiSSID, "Fuera de línea");
            if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
        }
    }, 5000);

    if (mqttClient) {
        try { mqttClient.disconnect(); } catch (e) { }
    }

    const clientId = "dosimat_pwa_" + Math.random().toString(16).substr(2, 8);
    const host = "broker.hivemq.com";
    const isHttps = window.location.protocol === "https:";

    mqttClient = new Paho.MQTT.Client(host, isHttps ? 8884 : 8000, clientId);

    mqttClient.onConnectionLost = (responseObject) => {
        if (responseObject.errorCode !== 0) {
            console.log("MQTT Conexión perdida: " + responseObject.errorMessage);
            if (nubeHandshakeTimeout) {
                clearTimeout(nubeHandshakeTimeout);
                nubeHandshakeTimeout = null;
            }
            if (modoConexion !== "BLE") setConexionModo("OFFLINE", globalWifiSSID, "Desconectado");
            setTimeout(connectNube, 5000);
        }
    };

    mqttClient.onMessageArrived = (message) => {
        const topic = message.destinationName;
        const payload = message.payloadString;
        try {
            const data = JSON.parse(payload);
            const innerData = data.tipo === "TELEMETRIA" ? data.data : (data.data || data);

            if (data.tipo === "ACK_CRON" || data.comando === "ACK_CRON" || data.status === "OK") {
                if (pendingCronogramaTimeoutId) {
                    clearTimeout(pendingCronogramaTimeoutId);
                    pendingCronogramaTimeoutId = null;
                    setCronogramaInputsDisabled(false);
                    showToast("🎉 Cronograma guardado y confirmado por el dosificador.");
                }
            }

            if (data.tipo === "ACK_CONFIG" || data.tipo === "ACK_CFG") {
                showToast("🎉 Parámetros confirmados por el dosificador.");
            }

            if (data.tipo === "LOGS_LIST" && data.logs) {
                renderLogsList(data.logs);
                return;
            }

            if (topic.startsWith(`dosimat/`) && topic.endsWith(`/telemetry`)) {
                if (nubeHandshakeTimeout) {
                    clearTimeout(nubeHandshakeTimeout);
                    nubeHandshakeTimeout = null;
                }
                lastTelemetryReceivedTs = Date.now();
                if (typeof window.onCloudTelemetrySuccess === 'function') {
                    window.onCloudTelemetrySuccess(data);
                }
                if (modoConexion !== "BLE") {
                    setConexionModo("NUBE", innerData.wifi_ssid || innerData.ssid || "");
                    updateUI(data, true);
                }
            } else if (topic === `dosimat/${currentMac}/config`) {
                updateConfigUI(innerData);
            } else if (topic === `dosimat/${currentMac}/programas`) {
                updateProgramasUI(innerData);
            } else if (topic === `dosimat/${currentMac}/logs`) {
                if (Array.isArray(innerData)) {
                    renderLogsList(innerData);
                } else {
                    appendLogToTerminal(typeof innerData === 'string' ? innerData : JSON.stringify(innerData));
                }
            }
        } catch (e) {
            console.error("Error procesando MQTT:", e);
        }
    };

    const options = {
        timeout: 4,
        useSSL: isHttps,
        onSuccess: () => {
            console.log(`MQTT Conectado a HiveMQ (Escuchando equipo: ${currentMac} -> dosimat/${currentMac}/telemetry)`);
            
            const connectStatus = document.getElementById('connectStatus');
            if (connectStatus) connectStatus.innerText = "Nube conectada (Esperando datos...)";
            
            mqttClient.subscribe(`dosimat/${currentMac}/telemetry`);
            mqttClient.subscribe(`dosimat/${currentMac}/config`);
            mqttClient.subscribe(`dosimat/${currentMac}/programas`);
            mqttClient.subscribe(`dosimat/${currentMac}/logs`);
            
            // Envío directo de petición de estado, config y programas por MQTT
            const sendMqttCmd = (cmdName) => {
                try {
                    const msg = new Paho.MQTT.Message(JSON.stringify({ comando: cmdName }));
                    msg.destinationName = `dosimat/${currentMac}/cmd`;
                    mqttClient.send(msg);
                } catch (e) { }
            };
            sendMqttCmd("GET_STATE");
            sendMqttCmd("GET_CONFIG");
            sendMqttCmd("GET_PROGRAMAS");
            
            if (window.mqttRescuePoll) clearInterval(window.mqttRescuePoll);
            window.mqttRescuePoll = setInterval(() => {
                if (modoConexion !== "NUBE" && modoConexion !== "BLE") {
                    if (modoConexion === "VERIFICANDO") {
                        console.log(`Reintentando GET_STATE / GET_CONFIG / GET_PROGRAMAS (${currentMac})...`);
                    }
                    sendMqttCmd("GET_STATE");
                    sendMqttCmd("GET_CONFIG");
                    sendMqttCmd("GET_PROGRAMAS");
                } else {
                    clearInterval(window.mqttRescuePoll);
                }
            }, 3000);
        },
        onFailure: (err) => {
            console.error("MQTT Failure:", err);
            if (nubeHandshakeTimeout) {
                clearTimeout(nubeHandshakeTimeout);
                nubeHandshakeTimeout = null;
            }
            if (modoConexion !== "BLE") setConexionModo("OFFLINE", globalWifiSSID, "Fallo Conexión MQTT");
            setTimeout(connectNube, 5000);
        }
    };

    mqttClient.connect(options);

    if (unsubscribeFirestore) unsubscribeFirestore();
    const docRef = doc(db, "equipos", currentMac, "estado", "actual");
    unsubscribeFirestore = onSnapshot(docRef, (docSnap) => {
        if (docSnap.exists()) {
            const data = docSnap.data();
            let isFresh = false;
            if (data.ultima_sincronizacion) {
                const now = Date.now();
                const syncTime = data.ultima_sincronizacion.toMillis ? data.ultima_sincronizacion.toMillis() : Number(data.ultima_sincronizacion);
                if (syncTime && (now - syncTime <= 15000)) {
                    isFresh = true;
                    lastTelemetryReceivedTs = Math.max(lastTelemetryReceivedTs, syncTime);
                }
            }
            updateUI(data, isFresh);
            
            if (modoConexion !== "BLE") {
                if (isFresh) {
                    if (nubeHandshakeTimeout) {
                        clearTimeout(nubeHandshakeTimeout);
                        nubeHandshakeTimeout = null;
                    }
                    setConexionModo("NUBE", data.wifi_ssid || "");
                }
            }
        }
    }, (err) => {
        console.warn("Firestore snapshot estado:", err.message);
    });

    if (unsubscribeConfig) unsubscribeConfig();
    if (modoConexion !== "BLE") {
        const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
        unsubscribeConfig = onSnapshot(cfgRef, (docSnap) => {
            if (docSnap.exists()) {
                updateConfigUI(docSnap.data());
            }
        }, (err) => {
            console.warn("Firestore snapshot config:", err.message);
        });

        getDoc(doc(db, "equipos", currentMac)).then(snap => {
            if (snap.exists()) {
                const rData = snap.data();
                if (rData.piscina || rData.poolDims || rData.bidon || rData.bidonConfig || rData.ubicacion || rData.userLocation) {
                    updateConfigUI(rData);
                }
            }
        }).catch(err => console.warn("Aviso leyendo doc root de equipo:", err));
    }

    if (unsubscribeProgramas) unsubscribeProgramas();
    if (modoConexion !== "BLE") {
        const progRef = doc(db, "equipos", currentMac, "programas", "actual");
        unsubscribeProgramas = onSnapshot(progRef, (docSnap) => {
            if (docSnap.exists()) {
                if (pendingCronogramaTimeoutId) {
                    clearTimeout(pendingCronogramaTimeoutId);
                    pendingCronogramaTimeoutId = null;
                    setCronogramaInputsDisabled(false);
                    showToast("🎉 Cronograma confirmado por el dosificador.");
                }
                updateProgramasUI(docSnap.data());
            }
        }, (err) => {
            console.warn("Firestore snapshot programas:", err.message);
        });
    }

    if (typeof loadCuentasCompartidasUI === "function") {
        loadCuentasCompartidasUI();
    }
}

// === ENVÍO DE COMANDOS Y FORMATO DE TIEMPO ===
async function sendCommand(obj, silent = false) {
    if (!currentMac && modoConexion !== "BLE") {
        if (!silent && typeof customAlert === "function") customAlert("No hay un equipo seleccionado.");
        return false;
    }

    if (modoConexion === "OFFLINE") {
        if (!silent) {
            showToast("⚠️ El equipo está desconectado.", true);
            if (typeof customAlert === "function") {
                customAlert("El equipo no responde o se encuentra desconectado. Verifica que esté encendido y conectado a la red, o conéctate mediante Bluetooth.", "Equipo Desconectado");
            }
        }
        return false;
    }

    if (modoConexion === "BLE" && typeof rxCharacteristic !== "undefined" && rxCharacteristic) {
        if (typeof bleTxQueue !== "undefined") {
            bleTxQueue.push(obj);
            if (!isBleTxActive) _processBleQueue();
        }
        if (!silent && typeof showToast === "function") showToast(`Comando enviado por BLE: ${obj.comando}`);
        return true;
    }

    if (modoConexion === "NUBE" && mqttClient && mqttClient.isConnected()) {
        try {
            const msg = new Paho.MQTT.Message(JSON.stringify(obj));
            msg.destinationName = `dosimat/${currentMac}/cmd`;
            mqttClient.send(msg);
            if (!silent && typeof showToast === "function") showToast(`Comando enviado: ${obj.comando}`);
        } catch (e) {
            console.error("Error enviando MQTT:", e);
        }
    }

    if (modoConexion === "NUBE") {
        try {
            const cmdRef = doc(db, "equipos", currentMac, "comandos", "solicitado");
            await setDoc(cmdRef, { ...obj, timestamp: Date.now() }, { merge: true });
        } catch (e) {
            console.warn("Resguardo Firestore omite escritura:", e);
        }
    }
}

function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

// === RENDERIZADO DEL DASHBOARD, ESTADOS Y TARJETAS TÁCTILES ===
function updateUI(raw_data, isLive = false) {
    if (!raw_data) return;
    const data = raw_data.tipo === "TELEMETRIA" ? raw_data.data : raw_data;

    if (data.modelo !== undefined) globalModelo = String(data.modelo).toUpperCase();
    if (data.bomba_on !== undefined) globalBombaOn = Number(data.bomba_on);

    if (data.fase_real !== undefined) globalEstadoDosificador = data.fase_real;
    else if (data.estado !== undefined) globalEstadoDosificador = data.estado;
    else if (data.est !== undefined) globalEstadoDosificador = (data.est === "FILTRO" && globalEstadoDosificador.startsWith("FILTRO")) ? globalEstadoDosificador : data.est;

    if (data.ult_warn !== undefined) {
        globalUltWarn = data.ult_warn;
    }
    if (globalEstadoDosificador !== "IDLE" && globalEstadoDosificador !== "PAUSA") {
        globalUltWarn = "";
    }

    if (data.modo !== undefined) globalModoCiclo = data.modo;
    if (data.m !== undefined) globalModoCiclo = data.m;
    
    // Protección contra paquetes desactualizados inmediatamente tras un clic del usuario
    const incomingRef = data.ref !== undefined ? data.ref : data.refuerzo;
    if (incomingRef !== undefined) {
        if (Date.now() - lastRefuerzoUserToggleTs > 1500) {
            globalRefuerzo = Number(incomingRef);
        } else if (Number(incomingRef) === Number(globalRefuerzo)) {
            lastRefuerzoUserToggleTs = 0; // Confirmado por el hardware
        }
    }
    if (data.anuladas !== undefined) globalDosisAnuladas = data.anuladas;

    // Desactivar refuerzo por sensor interno DS3231 en hardware si sigue activo (migración transparente a clima)
    const hwTempComp = (data.temp_comp !== undefined)
        ? (data.temp_comp === 1 || data.temp_comp === true)
        : (data.temp_comp_activa !== undefined ? (data.temp_comp_activa === 1 || data.temp_comp_activa === true) : false);
    if (hwTempComp && (modoConexion === "NUBE" || modoConexion === "BLE")) {
        if (currentMac && localStorage.getItem(`dosimat_weather_temp_comp_${currentMac}`) === null) {
            globalTempComp = true;
            localStorage.setItem(`dosimat_weather_temp_comp_${currentMac}`, "true");
            if (typeof db !== "undefined" && db) {
                setDoc(doc(db, "equipos", currentMac, "config", "actual"), {
                    weather_temp_comp_activa: true,
                    temp_comp_activa: false,
                    config_version: Date.now()
                }, { merge: true }).catch(() => {});
            }
        }
        if (Date.now() - lastHwTempCompDisableTs > 8000) {
            lastHwTempCompDisableTs = Date.now();
            sendCommand({ comando: "SET_TEMP_COMP", temp_comp: false, temp_offset: 0 });
        }
    }

    if (currentMac && localStorage.getItem(`dosimat_weather_temp_comp_${currentMac}`) !== null) {
        globalTempComp = localStorage.getItem(`dosimat_weather_temp_comp_${currentMac}`) === "true";
    }
    const tglTempComp = document.getElementById('tglTempComp');
    if (tglTempComp) tglTempComp.checked = globalTempComp;

    if (currentMac) {
        const cachedWeatherTs = parseInt(localStorage.getItem(`dosimat_ult_ref_weather_${currentMac}`) || "0");
        if (cachedWeatherTs > globalUltRefTs) globalUltRefTs = cachedWeatherTs;
    }
    if (globalUltRefTs === 0) {
        if (data.ult_ref_ts !== undefined) {
            globalUltRefTs = parseInt(data.ult_ref_ts) || 0;
        } else if (data.ultimo_refuerzo_temp_ts !== undefined) {
            globalUltRefTs = parseInt(data.ultimo_refuerzo_temp_ts) || 0;
        }
    }

    if (data.temp_offset !== undefined) {
        globalTempOffset = parseFloat(data.temp_offset);
        const inpTempOffset = document.getElementById('inpTempOffset');
        const lblTempValOffset = document.getElementById('lblTempValOffset');
        if (inpTempOffset) inpTempOffset.value = globalTempOffset;
        if (lblTempValOffset) lblTempValOffset.innerText = (globalTempOffset > 0 ? "+" : "") + globalTempOffset.toFixed(1) + "°C";
    }

    if (data.tr !== undefined) {
        const incomingTr = Number(data.tr);
        if (globalEstadoDosificador === "FILTRO_MANUAL") {
            currentDosisSec = incomingTr;
        } else if (globalEstadoDosificador !== "IDLE" && globalEstadoDosificador !== "PAUSA" && globalEstadoDosificador !== "RESET") {
            if (incomingTr > 0) {
                const now = Date.now();
                const calculatedRemaining = expectedPhaseEndTs > 0 ? Math.max(0, Math.round((expectedPhaseEndTs - now) / 1000)) : 0;
                // Si la diferencia es pequeña (<= 2s por jitter normal de red), ajustar suavemente el target sin saltar en UI
                if (expectedPhaseEndTs > 0 && Math.abs(calculatedRemaining - incomingTr) <= 2) {
                    expectedPhaseEndTs = now + (incomingTr * 1000);
                } else {
                    // Sincronización inicial o cambio de fase
                    expectedPhaseEndTs = now + (incomingTr * 1000);
                    currentDosisSec = incomingTr;
                }
            } else {
                expectedPhaseEndTs = 0;
                currentDosisSec = 0;
            }
        } else {
            expectedPhaseEndTs = 0;
            currentDosisSec = 0;
        }
    }

    let hwTemp = data.temp !== undefined ? data.temp : (data.temperatura !== undefined ? data.temperatura : (data.temp_rtc !== undefined ? data.temp_rtc : null));
    if (hwTemp !== null && !isNaN(Number(hwTemp))) {
        const activeOffset = data.temp_offset !== undefined ? Number(data.temp_offset) : globalTempOffset;
        globalRawTemp = Number(hwTemp) - (isNaN(activeOffset) ? 0 : activeOffset);
    }
    if (typeof renderTempInternaUI === "function") {
        renderTempInternaUI();
    }

    if (typeof renderThermalCardUI === "function") {
        renderThermalCardUI();
    }

    let rtcStr = data.rtc || data.rtc_time || data.hora_rtc || data.hora || data.time;
    const lblRTC = document.getElementById('lblRTC');
    if (lblRTC) {
        if (rtcStr) {
            lblRTC.innerText = rtcStr;
        } else {
            const now = new Date();
            lblRTC.innerText = now.toLocaleDateString('es-AR') + ' ' + now.toLocaleTimeString('es-AR', { hour12: false });
        }
    }

    if (isLive) {
        lastTelemetryReceivedTs = Date.now();
        if (modoConexion !== "BLE") {
            const wifiName = data.wifi_ssid || data.ssid || "";
            setConexionModo("NUBE", wifiName);
        }
    }

    actualizarPanelTemporada();
    updateSubtexto();
    actualizarLedVirtual();
    updatePanelEstadoBadges();

    if (data.dn15 !== undefined || data.dr15 !== undefined) {
        hardwareDosis15Cache.n = Number(data.dn15) || 0;
        hardwareDosis15Cache.r = Number(data.dr15) || 0;
        hardwareDosis15Cache.valid = true;
        actualizarMetricasDosis15Dias();
    }

    // Actualización dinámica del FONDO del Panel de Estado
    const panelEstado = document.querySelector('.panel-estado');
    if (panelEstado) {
        panelEstado.classList.remove('bg-green-soft', 'bg-blue-soft', 'bg-red-soft', 'bg-yellow-soft');
        if (globalEstadoDosificador === "PAUSA") {
            panelEstado.classList.add('bg-red-soft');
        } else if (globalEstadoDosificador === "DOSIS") {
            panelEstado.classList.add('bg-yellow-soft');
        } else if (globalEstadoDosificador.startsWith("FILTRO")) {
            panelEstado.classList.add('bg-blue-soft');
        } else if (globalDosisAnuladas > 0) {
            panelEstado.classList.add('bg-yellow-soft');
        } else {
            panelEstado.classList.add('bg-green-soft');
        }
    }

    // Texto de Estado Principal según especificaciones exactas
    const lblEstado = document.getElementById('lblEstado');
    const iconEstado = document.getElementById('iconEstado');

    let textoEstadoMostrar = globalEstadoDosificador;
    if (globalEstadoDosificador === "IDLE") textoEstadoMostrar = "EN ESPERA...";
    else if (globalEstadoDosificador === "DOSIS") textoEstadoMostrar = "DOSIFICANDO...";
    else if (globalEstadoDosificador.startsWith("FILTRO")) textoEstadoMostrar = "FILTRANDO...";
    else if (globalEstadoDosificador === "PAUSA") textoEstadoMostrar = "PAUSA";
    else if (globalEstadoDosificador === "RESET") textoEstadoMostrar = "REINICIANDO...";

    if (lblEstado) lblEstado.innerText = textoEstadoMostrar;
    if (iconEstado) {
        iconEstado.className = "material-symbols-outlined";
        if (globalEstadoDosificador === "IDLE") {
            iconEstado.innerText = "schedule";
            iconEstado.style.color = "var(--text-muted)";
        } else if (globalEstadoDosificador === "PAUSA") {
            iconEstado.innerText = "pause_circle";
            iconEstado.style.color = "var(--danger)";
        } else if (globalEstadoDosificador === "DOSIS") {
            iconEstado.innerText = "water_drop";
            iconEstado.style.color = "var(--warning)";
            iconEstado.classList.add('anim-drop');
        } else if (globalEstadoDosificador.startsWith("FILTRO")) {
            iconEstado.innerText = "mode_fan";
            iconEstado.style.color = "var(--accent)";
            iconEstado.classList.add('anim-fan');
        }
    }

    // Tarjeta Bomba
    const isBombaOn = (globalEstadoDosificador === "FILTRO" || globalEstadoDosificador === "DOSIS" || globalEstadoDosificador === "FILTRO_PRE" || globalEstadoDosificador === "FILTRO_POST" || globalEstadoDosificador === "FILTRO_MANUAL");
    const panelBomba = document.getElementById('panelBomba');
    const lblBomba = document.getElementById('lblBomba');
    const iconBomba = document.getElementById('iconBomba');

    if (lblBomba) lblBomba.innerText = isBombaOn ? "ON" : "OFF";
    if (panelBomba) {
        if (isBombaOn) {
            panelBomba.classList.add('active-on');
            if (iconBomba) {
                iconBomba.style.color = "var(--success)";
                iconBomba.classList.add('anim-fan');
            }
        } else {
            panelBomba.classList.remove('active-on');
            if (iconBomba) {
                iconBomba.style.color = "var(--text-muted)";
                iconBomba.classList.remove('anim-fan');
            }
        }
    }

    // Tarjeta Refuerzo
    const isRefuerzoOn = (globalRefuerzo === 1 || globalRefuerzo === true);
    const panelRefuerzo = document.getElementById('panelRefuerzo');
    const lblRefuerzo = document.getElementById('lblRefuerzo');
    const iconRefuerzo = document.getElementById('iconRefuerzo');

    if (lblRefuerzo) lblRefuerzo.innerText = isRefuerzoOn ? "ON" : "OFF";
    if (panelRefuerzo) {
        if (isRefuerzoOn) {
            panelRefuerzo.classList.add('active-warning');
            if (iconRefuerzo) iconRefuerzo.style.color = "var(--warning)";
        } else {
            panelRefuerzo.classList.remove('active-warning');
            if (iconRefuerzo) iconRefuerzo.style.color = "var(--text-muted)";
        }
    }

    // Tarjeta Dosis Manual (Activa exclusivamente durante fases de dosis manual)
    const isDosisManualOn = (globalModoCiclo === "MANUAL" && (globalEstadoDosificador === "FILTRO_PRE" || globalEstadoDosificador === "DOSIS" || (globalModelo !== "SCB" && globalEstadoDosificador === "FILTRO_POST")));
    const panelDosisManual = document.getElementById('panelDosisManual');
    const lblDosisManual = document.getElementById('lblDosisManual');
    const iconDosisManual = document.getElementById('iconDosisManual');

    if (lblDosisManual) lblDosisManual.innerText = isDosisManualOn ? "Activa" : "INICIAR";
    if (iconDosisManual) {
        if (isDosisManualOn) {
            iconDosisManual.style.color = "var(--warning)";
            if (globalEstadoDosificador === "DOSIS") iconDosisManual.classList.add('anim-drop');
            else iconDosisManual.classList.remove('anim-drop');
        } else {
            iconDosisManual.style.color = "var(--accent)";
            iconDosisManual.classList.remove('anim-drop');
        }
    }
    if (panelDosisManual) {
        if (isDosisManualOn) {
            panelDosisManual.classList.add('active-warning');
        } else {
            panelDosisManual.classList.remove('active-warning', 'active-on');
        }
    }

    // Tarjeta Pausa
    const isPausaOn = (globalEstadoDosificador === "PAUSA");
    const panelPausa = document.getElementById('panelPausa');
    const lblPausa = document.getElementById('lblPausa');
    const iconPausa = document.getElementById('iconPausa');

    if (lblPausa) lblPausa.innerText = isPausaOn ? "ON" : "OFF";
    if (panelPausa) {
        if (isPausaOn) {
            panelPausa.classList.remove('active-warning');
            panelPausa.classList.add('active-danger');
            if (iconPausa) iconPausa.style.color = "var(--danger)";
        } else {
            panelPausa.classList.remove('active-danger', 'active-warning');
            if (iconPausa) iconPausa.style.color = "var(--text-muted)";
        }
    }

    const lblAnuladas = document.getElementById('lblAnuladas');
    const lblAnuladasControl = document.getElementById('lblAnuladasControl');
    if (lblAnuladas) lblAnuladas.innerText = globalDosisAnuladas;
    if (lblAnuladasControl) lblAnuladasControl.innerText = globalDosisAnuladas;

    if (data.dosis_acum !== undefined || data.dosis_acumuladas !== undefined) {
        const dVal = parseFloat(data.dosis_acum !== undefined ? data.dosis_acum : data.dosis_acumuladas);
        if (!isNaN(dVal) && typeof bidonConfig !== "undefined") {
            bidonConfig.dosisAcumuladasHardware = dVal;
            if (typeof renderBidonUI === "function") renderBidonUI();
        }
    }

    if (data.wifi_ssid || (data.data && data.data.wifi_ssid)) {
        const detectedSsid = data.wifi_ssid || data.data.wifi_ssid;
        if (detectedSsid) {
            globalWifiSSID = detectedSsid;
            if (currentMac) localStorage.setItem(`dosimat_wifi_ssid_${currentMac}`, detectedSsid);
            localStorage.setItem("dosimat_wifi_ssid", detectedSsid);
        }
    }

    renderModeloUI();
}

function obtenerMensajeRefuerzoTemp() {
    const isRefuerzoOn = (globalRefuerzo === 1 || globalRefuerzo === true || globalRefuerzo === "1");
    if (isRefuerzoOn) {
        return null;
    }

    if (!globalTempComp || globalTemp === null || globalTemp < 29.0) return null;

    const intervalDays = globalTemp > 32.0 ? 3 : 4;
    const intervalSecs = intervalDays * 24 * 3600;

    const nowEpoch = Math.floor(Date.now() / 1000);
    const timeSinceLastBooster = nowEpoch - globalUltRefTs;
    const timeRemaining = intervalSecs - timeSinceLastBooster;

    if (timeRemaining <= 300 || globalUltRefTs === 0) {
        return {
            tipo: "inminente",
            texto: `Índice Térmico (${globalTemp.toFixed(1)}°C prom.): Se aplicará doble dosis en el próximo ciclo.`
        };
    } else {
        const nextTriggerDate = new Date((globalUltRefTs + intervalSecs) * 1000);
        const dateOptions = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false };
        const dateStr = nextTriggerDate.toLocaleString('es-AR', dateOptions);
        return {
            tipo: "programado",
            texto: `Índice Térmico (${globalTemp.toFixed(1)}°C prom.): Próxima doble dosis programada para después del ${dateStr}.`
        };
    }
}

function updateSubtexto() {
    const lblEstadoSubtexto = document.getElementById('lblEstadoSubtexto');
    if (!lblEstadoSubtexto) return;

    const isBleOnlyMode = (localStorage.getItem("dosimat_connectivity_mode") === "BLE");
    const isTech = (typeof userEsTecnicoOAdmin !== 'undefined' && userEsTecnicoOAdmin) || 
                   (localStorage.getItem("dosimat_user_role") === "tecnico" || localStorage.getItem("dosimat_user_role") === "super_admin");

    // 1. Si está en Modo Solo Bluetooth y aún no se conectó por BLE
    if (isBleOnlyMode && modoConexion !== "BLE") {
        const lblEstado = document.getElementById('lblEstado');
        const iconEstado = document.getElementById('iconEstado');
        const panelEstado = document.querySelector('.panel-estado');

        if (lblEstado) {
            lblEstado.innerText = "MODO LOCAL (BLUETOOTH)";
            lblEstado.style.color = "var(--accent)";
        }
        if (iconEstado) {
            iconEstado.innerText = "bluetooth";
            iconEstado.style.color = "var(--accent)";
            iconEstado.className = "material-symbols-outlined";
        }
        if (panelEstado) {
            panelEstado.classList.remove('bg-green-soft', 'bg-red-soft', 'bg-yellow-soft');
            panelEstado.classList.add('bg-blue-soft');
        }

        lblEstadoSubtexto.innerHTML = `
            <div style="background: rgba(2, 132, 199, 0.12); border: 1px solid var(--accent); color: var(--accent); padding: 0.45rem 0.75rem; border-radius: 8px; font-weight: 700; font-size: 0.88rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem; margin-top: 0.2rem;">
                <span class="material-symbols-outlined" style="font-size: 1.2rem;">bluetooth_searching</span>
                Listo para conectar por Bluetooth
            </div>
            <button id="btnConnectBleFromPanel" class="btn" type="button" style="margin-top: 0.6rem; width: 100%; max-width: 270px; padding: 0.55rem 1rem; font-weight: 700; font-size: 0.86rem; display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; background: var(--accent); color: white; border-radius: 8px; box-shadow: 0 2px 8px rgba(2, 132, 199, 0.35);">
                <span class="material-symbols-outlined" style="font-size: 1.2rem;">bluetooth</span>
                <span>Conectar por Bluetooth</span>
            </button>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 0.35rem;">
                Toca para conectarte al dosificador y operar localmente.
            </div>
        `;
        return;
    }

    // 2. Si está en Modo WiFi / Nube pero no tiene equipo vinculado y no está por BLE
    if (!currentMac && modoConexion !== "BLE") {
        const lblEstado = document.getElementById('lblEstado');
        const iconEstado = document.getElementById('iconEstado');
        const panelEstado = document.querySelector('.panel-estado');

        if (lblEstado) {
            lblEstado.innerText = "SIN EQUIPO VINCULADO";
            lblEstado.style.color = "var(--danger)";
        }
        if (iconEstado) {
            iconEstado.innerText = "device_unknown";
            iconEstado.style.color = "var(--danger)";
            iconEstado.className = "material-symbols-outlined";
        }
        if (panelEstado) {
            panelEstado.classList.remove('bg-green-soft', 'bg-blue-soft', 'bg-yellow-soft');
            panelEstado.classList.add('bg-red-soft');
        }

        const msgDetalle = isTech
            ? "Conéctate por Bluetooth en Ajustes o selecciona un equipo en la pestaña de Técnicos."
            : "Conéctate a tu dosificador por Bluetooth para comenzar a usarlo y vincularlo a tu cuenta.";

        lblEstadoSubtexto.innerHTML = `
            <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid var(--danger); color: var(--danger); padding: 0.5rem 0.75rem; border-radius: 8px; font-weight: 700; font-size: 0.88rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem; margin-top: 0.2rem;">
                <span class="material-symbols-outlined" style="font-size: 1.2rem;">warning</span>
                ⚠️ Atención: No hay ningún equipo seleccionado.
            </div>
            <button id="btnConnectBleFromPanel" class="btn" type="button" style="margin-top: 0.6rem; width: 100%; max-width: 270px; padding: 0.55rem 1rem; font-weight: 700; font-size: 0.86rem; display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; background: var(--accent); color: white; border-radius: 8px; box-shadow: 0 2px 8px rgba(2, 132, 199, 0.35);">
                <span class="material-symbols-outlined" style="font-size: 1.2rem;">bluetooth_searching</span>
                <span>Buscar Dosificador por Bluetooth</span>
            </button>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 0.35rem;">
                ${msgDetalle}
            </div>
        `;
        return;
    } else if (modoConexion === "VERIFICANDO") {
        const lblEstado = document.getElementById('lblEstado');
        const iconEstado = document.getElementById('iconEstado');
        const panelEstado = document.querySelector('.panel-estado');

        if (lblEstado) {
            lblEstado.innerText = "VERIFICANDO...";
            lblEstado.style.color = "var(--warning, #f59e0b)";
        }
        if (iconEstado) {
            iconEstado.innerText = "sync";
            iconEstado.style.color = "var(--warning, #f59e0b)";
            iconEstado.className = "material-symbols-outlined anim-spin";
        }
        if (panelEstado) {
            panelEstado.classList.remove('bg-green-soft', 'bg-red-soft', 'bg-yellow-soft', 'bg-blue-soft');
        }
        lblEstadoSubtexto.innerHTML = `
            <div style="color: var(--text-muted); font-size: 0.85rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem; margin-top: 0.2rem;">
                <span class="material-symbols-outlined anim-spin" style="font-size: 1.1rem; color: var(--warning, #f59e0b);">sync</span>
                <span>Verificando enlace en vivo con el dosificador...</span>
            </div>
        `;
        return;
    } else if (modoConexion === "OFFLINE") {
        const lblEstado = document.getElementById('lblEstado');
        const iconEstado = document.getElementById('iconEstado');
        const panelEstado = document.querySelector('.panel-estado');

        if (lblEstado) {
            lblEstado.innerText = "EQUIPO DESCONECTADO";
            lblEstado.style.color = "var(--danger)";
        }
        if (iconEstado) {
            iconEstado.innerText = "wifi_off";
            iconEstado.style.color = "var(--danger)";
        }
        if (panelEstado) {
            panelEstado.classList.remove('bg-green-soft', 'bg-blue-soft', 'bg-yellow-soft');
            panelEstado.classList.add('bg-red-soft');
        }
        lblEstadoSubtexto.innerHTML = `
            <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid var(--danger); color: var(--danger); padding: 0.5rem 0.75rem; border-radius: 8px; font-weight: 700; font-size: 0.88rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem; margin-top: 0.2rem;">
                <span class="material-symbols-outlined" style="font-size: 1.2rem;">cloud_off</span>
                ⚠️ Sin comunicación en tiempo real con el dosificador
            </div>
            <button id="btnConnectBleFromPanel" class="btn outline" type="button" style="margin-top: 0.6rem; width: 100%; max-width: 260px; padding: 0.5rem 1rem; font-weight: 700; font-size: 0.85rem; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; border-color: var(--accent); color: var(--accent); background: rgba(59, 130, 246, 0.05); border-radius: 8px;">
                <span class="material-symbols-outlined" style="font-size: 1.15rem;">bluetooth</span>
                <span>Conectar por Bluetooth</span>
            </button>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 0.35rem;">
                Verifica que el equipo esté encendido y conectado a la red, o conéctate mediante Bluetooth.
            </div>
        `;
        return;
    } else {
        const lblEstado = document.getElementById('lblEstado');
        if (lblEstado) lblEstado.style.color = "";
    }

    const tr = currentDosisSec;
    const isManual = globalModoCiclo === "MANUAL";

    if (globalEstadoDosificador === "IDLE") {
        const prox = calcularProximoEvento();
        let html = "";
        if (prox) {
            const iconTempHTML = prox.esTemporadaAlta
                ? `<span class="material-symbols-outlined" style="font-size: 1.1rem; color: var(--warning); vertical-align: middle;" title="Temporada Alta">wb_sunny</span>`
                : `<span class="material-symbols-outlined" style="font-size: 1.1rem; color: var(--accent); vertical-align: middle;" title="Temporada Baja">ac_unit</span>`;

            const iconRefuerzoHTML = prox.refuerzoActivo
                ? ` - <span class="material-symbols-outlined" style="font-size: 1.1rem; color: var(--warning); vertical-align: middle;" title="Refuerzo Activo">bolt</span>`
                : "";

            const line1 = `${prox.tipo} - ${prox.diaTexto}`;
            let line2 = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle; color: var(--text-muted);">schedule</span> - ${prox.duracionTexto}`;

            if (prox.esDosis) {
                line2 += ` - ${iconTempHTML}${iconRefuerzoHTML}`;
            }

            html = `<div style="font-size: 0.95rem; color: var(--text-main); margin-bottom: 2px;">${line1}</div>`;
            html += `<div style="font-size: 0.85rem; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: 4px;">${line2}</div>`;
        } else {
            html = `<div style="font-size: 0.9rem; color: var(--text-muted);">Esperando ciclo de dosificación.</div>`;
        }

        if (globalDosisAnuladas > 0) {
            html += `<div style="color: var(--warning); font-size: 0.8rem; margin-top: 4px; font-weight: 600;">⚠️ Próxima dosis automática ANULADA (restan: ${globalDosisAnuladas})</div>`;
        }
        if (globalUltWarn && globalEstadoDosificador === "IDLE") {
            html += `<div style="background: rgba(245, 158, 11, 0.18); border: 1px solid var(--warning); color: var(--warning); padding: 0.5rem 0.75rem; border-radius: 8px; font-weight: 700; font-size: 0.88rem; display: flex; align-items: center; justify-content: center; gap: 0.4rem; margin-top: 0.45rem;">
                <span class="material-symbols-outlined" style="font-size: 1.2rem; color: var(--warning);">warning</span>
                ⚠️ ${globalUltWarn}
            </div>`;
        }
        lblEstadoSubtexto.innerHTML = html;
    } else if (globalEstadoDosificador === "FILTRO_MANUAL") {
        lblEstadoSubtexto.innerText = `Bomba de filtrado activa durante: ${formatTime(tr)}`;
    } else if (globalEstadoDosificador === "FILTRO_PRE") {
        lblEstadoSubtexto.innerText = `Filtrado de estabilización de caudal - Fin de fase en: ${formatTime(tr)}`;
    } else if (globalEstadoDosificador === "DOSIS") {
        lblEstadoSubtexto.innerText = isManual ? `DOSIS MANUAL - Dosificando cloro - Restan: ${formatTime(tr)}` : `Dosificando cloro - Restan: ${formatTime(tr)}`;
    } else if (globalEstadoDosificador === "FILTRO_POST") {
        lblEstadoSubtexto.innerText = `Bomba de filtrado activa (Post-Dosis). Fin de fase en: ${formatTime(tr)}`;
    } else if (globalEstadoDosificador === "FILTRO") {
        lblEstadoSubtexto.innerText = `Bomba de filtrado activa. Fin de fase en: ${formatTime(tr)}`;
    } else if (globalEstadoDosificador === "PAUSA") {
        lblEstadoSubtexto.innerText = "Ciclo suspendido temporalmente por mantenimiento.";
    } else if (globalEstadoDosificador === "RESET") {
        lblEstadoSubtexto.innerText = "Inicializando hardware...";
    }

    const isRefuerzoOn = (globalRefuerzo === 1 || globalRefuerzo === true || globalRefuerzo === "1");
    if (globalTemp !== null && globalTemp >= 27 && globalEstadoDosificador !== "PAUSA" && globalDosisAnuladas === 0 && !isRefuerzoOn && !globalTempComp) {
        const colorRec = globalTemp > 30 ? "var(--danger)" : "var(--warning)";
        const iconRec = globalTemp > 30 ? "local_fire_department" : "wb_sunny";
        const textoRec = globalTemp > 30 
            ? "🔥 Índice térmico crítico (>30°C prom.). Se recomienda activar el Refuerzo."
            : "☀️ Índice térmico elevado (27-30°C prom.). Se recomienda activar el Refuerzo.";
        
        const recHTML = `<div style="color: ${colorRec}; font-size: 0.82rem; margin-top: 6px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 4px; background: rgba(255,255,255,0.05); padding: 4px 8px; border-radius: 6px;"><span class="material-symbols-outlined" style="font-size: 1rem;">${iconRec}</span> ${textoRec}</div>`;
        
        if (globalEstadoDosificador === "IDLE") {
            lblEstadoSubtexto.innerHTML += recHTML;
        } else {
            lblEstadoSubtexto.innerHTML = `<div>${lblEstadoSubtexto.innerText}</div>` + recHTML;
        }
    }

    const msgComp = obtenerMensajeRefuerzoTemp();
    if (msgComp && globalEstadoDosificador !== "PAUSA" && globalDosisAnuladas === 0) {
        const compHTML = `<div style="color: var(--warning); font-size: 0.82rem; margin-top: 6px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 4px; background: rgba(255,255,255,0.05); padding: 4px 8px; border-radius: 6px;"><span class="material-symbols-outlined" style="font-size: 1.1rem; color: var(--warning);">thermostat</span> ${msgComp.texto}</div>`;
        if (globalEstadoDosificador === "IDLE") {
            lblEstadoSubtexto.innerHTML += compHTML;
        } else {
            lblEstadoSubtexto.innerHTML = `<div>${lblEstadoSubtexto.innerText}</div>` + compHTML;
        }
    }
    if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
}

setInterval(() => {
    if (globalEstadoDosificador === "FILTRO_MANUAL") {
        currentDosisSec++;
        updateSubtexto();
    } else if (globalEstadoDosificador !== "IDLE" && globalEstadoDosificador !== "PAUSA" && globalEstadoDosificador !== "RESET") {
        if (expectedPhaseEndTs > 0) {
            const now = Date.now();
            const remaining = Math.max(0, Math.round((expectedPhaseEndTs - now) / 1000));
            currentDosisSec = remaining;
            updateSubtexto();
            if (remaining === 0) {
                expectedPhaseEndTs = 0;
                globalEstadoDosificador = "IDLE";
                updateSubtexto();
                updateUI({ estado: "IDLE", tr: 0 });
            }
        } else if (currentDosisSec > 0) {
            currentDosisSec--;
            updateSubtexto();
            if (currentDosisSec === 0) {
                globalEstadoDosificador = "IDLE";
                updateSubtexto();
                updateUI({ estado: "IDLE", tr: 0 });
            }
        }
    }
}, 1000);

// === WATCHDOG DE CONEXIÓN EN VIVO Y LATIDO TELEMÉTRICO ===
setInterval(() => {
    if (!currentMac && modoConexion !== "BLE") {
        if (modoConexion !== "OFFLINE") setConexionModo("OFFLINE", "", "Sin Equipo");
        return;
    }

    if (modoConexion === "BLE") {
        const isBleGattConnected = (typeof bleDevice !== "undefined" && bleDevice && bleDevice.gatt && bleDevice.gatt.connected);
        if (!isBleGattConnected) {
            setConexionModo("OFFLINE", "", "BLE Desconectado");
        } else if (lastTelemetryReceivedTs > 0 && (Date.now() - lastTelemetryReceivedTs > 12000)) {
            setConexionModo("OFFLINE", "", "Sin Respuesta BLE");
        }
    } else if (modoConexion === "NUBE") {
        if (lastTelemetryReceivedTs > 0 && (Date.now() - lastTelemetryReceivedTs > 12000)) {
            setConexionModo("OFFLINE", globalWifiSSID, "Fuera de línea");
        }
    }
}, 3000);

// === EVENTOS CLICK TARJETAS TÁCTILES DASHBOARD ===
const pBomba = document.getElementById('panelBomba');
if (pBomba) {
    pBomba.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado. No es posible encender o apagar la bomba.", "Sin Conexión");
            return;
        }
        if (globalModelo === "SCB") {
            customAlert("En la versión Dosimat_IoT SCB la bomba de filtrado no es controlada por el equipo.", "Bomba Externa");
            return;
        }
        const isBombaOn = (globalEstadoDosificador === "FILTRO" || globalEstadoDosificador === "DOSIS" || globalEstadoDosificador === "FILTRO_PRE" || globalEstadoDosificador === "FILTRO_POST" || globalEstadoDosificador === "FILTRO_MANUAL");
        if (isBombaOn) {
            sendCommand({ comando: "CANCEL_CYCLE" });
        } else {
            sendCommand({ comando: "START_PUMP" });
        }
    };
}

const pTemp = document.getElementById('panelTemp');
if (pTemp) {
    pTemp.onclick = () => {
        const topic = HELP_TOPICS["indice-termico"];
        if (topic) customAlert(topic.text, topic.title);
    };
}

const pTemporada = document.getElementById('panelTemporada');
if (pTemporada) {
    pTemporada.onclick = () => {
        const topic = HELP_TOPICS["temporadas"];
        if (topic) customAlert(topic.text, topic.title);
    };
}

const pRefuerzo = document.getElementById('panelRefuerzo');
if (pRefuerzo) {
    pRefuerzo.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado. No es posible activar o desactivar el refuerzo.", "Sin Conexión");
            return;
        }
        const isRefuerzoOn = (globalRefuerzo === 1 || globalRefuerzo === true);
        const nuevoValor = isRefuerzoOn ? 0 : 1;
        globalRefuerzo = nuevoValor;
        lastRefuerzoUserToggleTs = Date.now();
        updateUI({});
        sendCommand({ comando: "SET_REFUERZO", refuerzo: nuevoValor === 1 });
    };
}

const pDosisManual = document.getElementById('panelDosisManual');
if (pDosisManual) {
    pDosisManual.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado. No es posible iniciar una dosificación manual.", "Sin Conexión");
            return;
        }
        const isDosisManualOn = (globalModoCiclo === "MANUAL" && (globalEstadoDosificador === "FILTRO_PRE" || globalEstadoDosificador === "DOSIS" || (globalModelo !== "SCB" && globalEstadoDosificador === "FILTRO_POST")));
        if (isDosisManualOn) {
            globalModoCiclo = "AUTO";
            globalEstadoDosificador = "IDLE";
            updateUI({ estado: "IDLE", modo: "AUTO" });
            sendCommand({ comando: "CANCEL_CYCLE" });
        } else {
            if (globalModelo === "SCB") {
                const isBombaFuncionando = (globalBombaOn === 1 || globalEstadoDosificador === "DOSIS" || globalEstadoDosificador.startsWith("FILTRO"));
                if (!isBombaFuncionando) {
                    customAlert("Para poder iniciar una dosificación, la bomba de filtrado debe estar en funcionamiento.", "Bomba Apagada");
                    return;
                }
            }

            // En modelo CB, si la bomba está funcionando (FILTRO_MANUAL, FILTRO, etc.),
            // enviamos CANCEL_CYCLE y tras 250ms START_CYCLE para que el hardware lo tome en IDLE sin obligar a apagar la bomba.
            const isBombaOnCB = (globalModelo !== "SCB" && (globalEstadoDosificador === "FILTRO_MANUAL" || globalEstadoDosificador === "FILTRO" || globalEstadoDosificador.startsWith("FILTRO") || globalBombaOn === 1));

            if (isBombaOnCB) {
                globalModoCiclo = "MANUAL";
                globalEstadoDosificador = "FILTRO_PRE";
                updateUI({ estado: "FILTRO_PRE", modo: "MANUAL" });
                sendCommand({ comando: "CANCEL_CYCLE" });
                setTimeout(() => {
                    sendCommand({ comando: "START_CYCLE", refuerzo: false });
                }, 250);
                return;
            }

            globalModoCiclo = "MANUAL";
            globalEstadoDosificador = "FILTRO_PRE";
            updateUI({ estado: "FILTRO_PRE", modo: "MANUAL" });
            sendCommand({ comando: "START_CYCLE", refuerzo: false });
        }
    };
}

const pPausa = document.getElementById('panelPausa');
if (pPausa) {
    pPausa.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado.", "Sin Conexión");
            return;
        }
        const isPausaOn = (globalEstadoDosificador === "PAUSA");
        if (isPausaOn) {
            sendCommand({ comando: "RESUME_CYCLE" });
        } else {
            sendCommand({ comando: "PAUSE_CYCLE" });
        }
    };
}

const btnSumar = document.getElementById('btnSumarAnulada');
if (btnSumar) {
    btnSumar.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado.", "Sin Conexión");
            return;
        }
        if (globalDosisAnuladas < 5) {
            globalDosisAnuladas++;
            updateUI({});
            sendCommand({ comando: "SET_ANULADAS", anuladas: globalDosisAnuladas });
        }
    };
}

const btnRestar = document.getElementById('btnRestarAnulada');
if (btnRestar) {
    btnRestar.onclick = () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado.", "Sin Conexión");
            return;
        }
        if (globalDosisAnuladas > 0) {
            globalDosisAnuladas--;
            updateUI({});
            sendCommand({ comando: "SET_ANULADAS", anuladas: globalDosisAnuladas });
        }
    };
}

const tglTempComp = document.getElementById('tglTempComp');
if (tglTempComp) {
    tglTempComp.onchange = () => {
        globalTempComp = tglTempComp.checked;
        if (currentMac) {
            localStorage.setItem(`dosimat_weather_temp_comp_${currentMac}`, String(globalTempComp));
        }
        if (currentMac && typeof db !== "undefined" && db) {
            const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
            setDoc(cfgRef, {
                weather_temp_comp_activa: globalTempComp,
                temp_comp_activa: false,
                config_version: Date.now()
            }, { merge: true }).catch(e => console.warn("Error guardando compensación térmica:", e));
        }
        if (modoConexion === "NUBE" || modoConexion === "BLE") {
            sendCommand({ comando: "SET_TEMP_COMP", temp_comp: false, temp_offset: 0 });
            if (typeof evaluateWeatherThermalBoost === "function") evaluateWeatherThermalBoost();
        }
        updatePanelEstadoBadges();
        updateUI({});
    };
}

const inpTempOffset = document.getElementById('inpTempOffset');
if (inpTempOffset) {
    inpTempOffset.onchange = () => {
        const val = parseFloat(inpTempOffset.value);
        globalTempOffset = val;
        const lbl = document.getElementById('lblTempValOffset');
        if (lbl) lbl.innerText = (val > 0 ? "+" : "") + val.toFixed(1) + "°C";

        sendCommand({ comando: "SET_TEMP_COMP", temp_comp: globalTempComp, temp_offset: globalTempOffset });
        
        if (modoConexion === "NUBE" && currentMac) {
            const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
            updateDoc(cfgRef, {
                temp_offset: globalTempOffset,
                config_version: Date.now()
            }).catch(e => console.warn("Error guardando temp_offset en Firestore:", e));
        }
    };
    inpTempOffset.oninput = () => {
        const val = parseFloat(inpTempOffset.value);
        const lbl = document.getElementById('lblTempValOffset');
        if (lbl) lbl.innerText = (val > 0 ? "+" : "") + val.toFixed(1) + "°C";
    };
}

// === GESTIÓN DE PROGRAMAS / CRONOGRAMAS ===
function setCronogramaInputsDisabled(disabled) {
    document.querySelectorAll('#cronogramaContainer input, #cronogramaContainer button, #cronogramaContainer .day-btn, #btnAgregarHorario, #btnProgAuto, #btnGuardarCronograma').forEach(el => {
        if (el.classList.contains('day-btn')) {
            el.style.pointerEvents = disabled ? 'none' : 'auto';
        } else {
            el.disabled = disabled;
        }
    });
}

function markProgramasChanged() {
    unsavedProgramasChanges = true;
    actualizarPanelTemporada();
}

function agregarFilaCronograma(inicio = "21:00", duracion = 60, dosifica = true, dias = "0123456") {
    const container = document.getElementById('cronogramaContainer');
    if (!container) return;

    const div = document.createElement('div');
    div.className = 'crono-row';

    const topRow = document.createElement('div');
    topRow.className = 'crono-fields-grid';

    topRow.innerHTML = `
        <div class="crono-field">
            <label>Hora Inicio</label>
            <input type="time" class="inp-time" value="${inicio}">
        </div>
        <div class="crono-field">
            <label>Duración (min)</label>
            <input type="number" class="inp-dur" value="${duracion}" placeholder="Min">
        </div>
        <div class="crono-field checkbox-field">
            <label>Dosificar</label>
            <label style="display:flex; align-items:center; gap:0.25rem; font-size:0.85rem; margin:0; font-weight:600; cursor:pointer;">
                <input type="checkbox" class="inp-dosis" ${dosifica ? 'checked' : ''}> Cloro
            </label>
        </div>
        <div class="crono-field del-field">
            <button class="btn-del" title="Eliminar este horario" type="button">
                <span class="material-symbols-outlined">delete</span>
            </button>
        </div>
    `;

    const btnDel = topRow.querySelector('.btn-del');
    if (btnDel) {
        btnDel.onclick = async () => {
            const hora = topRow.querySelector('.inp-time')?.value || inicio;
            const confirmed = await customConfirm(
                `¿Estás seguro de eliminar el horario de las ${hora}?`,
                "Eliminar Horario",
                "Eliminar",
                "Cancelar"
            );
            if (confirmed) {
                div.remove();
                markProgramasChanged();
                showToast(`Horario de las ${hora} eliminado.`);
            }
        };
    }

    topRow.querySelectorAll('input').forEach(inp => {
        inp.addEventListener('input', () => {
            markProgramasChanged();
        });
    });

    const diasRow = document.createElement('div');
    diasRow.className = 'day-container';
    const letras = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
    letras.forEach((l, index) => {
        const btn = document.createElement('div');
        btn.className = 'day-btn';
        if (dias.includes(index.toString())) btn.classList.add('active');
        btn.innerText = l;
        btn.onclick = () => {
            btn.classList.toggle('active');
            markProgramasChanged();
        };
        diasRow.appendChild(btn);
    });

    div.appendChild(topRow);
    div.appendChild(diasRow);
    container.appendChild(div);
    if (typeof renderModeloUI === "function") renderModeloUI();
}

function updateProgramasUI(data) {
    console.log("Recibido updateProgramasUI:", data);
    if (!data) return;
    lastProgramasData = data;
    const list = document.getElementById('cronogramaContainer');
    if (!list) return;

    list.innerHTML = '';

    for (let i = 1; i <= 10; i++) {
        const inicio = data[`PR${i}_inicio`];
        const duracion = data[`PR${i}_duracion_min`];
        const dosifica = data[`PR${i}_dosifica`];
        const dias = data[`PR${i}_dias`];

        if (inicio && duracion > 0) {
            const diasStr = Array.isArray(dias) ? dias.join('') : (dias !== undefined ? String(dias) : "0123456");
            agregarFilaCronograma(inicio, duracion, !!dosifica, diasStr);
        }
    }

    if (list.children.length === 0) {
        agregarFilaCronograma("21:00", 60, true, "0123456");
    }
    unsavedProgramasChanges = false;
    if (typeof renderModeloUI === "function") renderModeloUI();
    if (typeof updateSubtexto === 'function') updateSubtexto();
    if (typeof renderCalendarView === 'function') renderCalendarView();
}

function renderCalendarView() {
    const container = document.getElementById('calendarDaysContainer');
    const lblSummary = document.getElementById('lblCalendarWeekSummary');
    if (!container) return;

    const programasList = (typeof obtenerListaProgramas === "function") ? obtenerListaProgramas() : [];
    const dayNames = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO", "DOMINGO"];
    const todayIndex = (new Date().getDay() + 6) % 7; // 0 = Lunes, ..., 6 = Domingo

    let totalSemanalFiltroMin = 0;
    let totalSemanalDosisCount = 0;

    container.innerHTML = "";

    dayNames.forEach((dName, dayIdx) => {
        const isToday = (dayIdx === todayIndex);
        const dayCard = document.createElement('div');
        dayCard.className = `calendar-day-card ${isToday ? 'is-today' : ''}`;

        const dayEvents = [];
        programasList.forEach(p => {
            if (p.dias && p.dias.includes(dayIdx.toString()) && p.duracion > 0) {
                dayEvents.push(p);
            }
        });

        dayEvents.sort((a, b) => (a.on || "").localeCompare(b.on || ""));

        let dayFiltroMin = 0;
        let dayDosisCount = 0;

        dayEvents.forEach(e => {
            dayFiltroMin += e.duracion;
            if (e.dosifica) dayDosisCount++;
        });

        totalSemanalFiltroMin += dayFiltroMin;
        totalSemanalDosisCount += dayDosisCount;

        let dayTotalsText = "0 min";
        if (dayEvents.length > 0) {
            if (globalModelo === "SCB") {
                dayTotalsText = `${dayDosisCount} ${dayDosisCount === 1 ? 'dosis' : 'dosis'}`;
            } else {
                const horas = Math.floor(dayFiltroMin / 60);
                const mins = dayFiltroMin % 60;
                let filtroStr = (horas > 0) ? `${horas}h ${mins > 0 ? mins + 'm' : ''}` : `${mins}m`;
                dayTotalsText = `${filtroStr} filtrado`;
                if (dayDosisCount > 0) {
                    dayTotalsText += ` · ${dayDosisCount} ${dayDosisCount === 1 ? 'dosis' : 'dosis'}`;
                }
            }
        }

        let eventsHTML = "";
        if (dayEvents.length === 0) {
            eventsHTML = `<div class="calendar-empty-day">Sin programación activa</div>`;
        } else {
            dayEvents.forEach(e => {
                const isDosis = !!e.dosifica;
                let typeText = "";
                let typeIcon = "autorenew";
                let itemClass = "filtro-only";

                if (globalModelo === "SCB") {
                    typeText = "Dosis de Cloro";
                    typeIcon = "water_drop";
                    itemClass = "dosis";
                } else {
                    if (isDosis) {
                        typeText = "Dosis + Filtrado";
                        typeIcon = "water_drop";
                        itemClass = "dosis";
                    } else {
                        typeText = "Solo Filtrado";
                        typeIcon = "autorenew";
                        itemClass = "filtro-only";
                    }
                }

                eventsHTML += `
                    <div class="calendar-event-item ${itemClass}">
                        <div class="calendar-event-type">
                            <span class="material-symbols-outlined">${typeIcon}</span>
                            <span>${typeText}</span>
                        </div>
                        <div class="calendar-event-time">
                            <span class="material-symbols-outlined">schedule</span>
                            <span>${e.on} (${e.duracion} min)</span>
                        </div>
                    </div>
                `;
            });
        }

        dayCard.innerHTML = `
            <div class="calendar-day-header">
                <div class="calendar-day-name">
                    <span>${dName}</span>
                    ${isToday ? '<span class="badge-today">HOY</span>' : ''}
                </div>
                <div class="calendar-day-totals">${dayTotalsText}</div>
            </div>
            <div class="calendar-day-events">
                ${eventsHTML}
            </div>
        `;
        container.appendChild(dayCard);
    });

    if (lblSummary) {
        if (globalModelo === "SCB") {
            lblSummary.innerText = `${totalSemanalDosisCount} dosis / sem`;
        } else {
            const hTotal = (totalSemanalFiltroMin / 60).toFixed(1).replace('.0', '');
            lblSummary.innerText = `${hTotal} h filtrado · ${totalSemanalDosisCount} dosis / sem`;
        }
    }
}

// Sub-Navegación Programación (Editor vs Calendario)
const btnSubnavEditor = document.getElementById('btnSubnavEditor');
const btnSubnavCalendario = document.getElementById('btnSubnavCalendario');
const subtabProgEditor = document.getElementById('subtab-prog-editor');
const subtabProgCalendario = document.getElementById('subtab-prog-calendario');

if (btnSubnavEditor && btnSubnavCalendario) {
    btnSubnavEditor.onclick = () => {
        btnSubnavEditor.classList.add('active');
        btnSubnavCalendario.classList.remove('active');
        if (subtabProgEditor) subtabProgEditor.style.display = 'block';
        if (subtabProgCalendario) subtabProgCalendario.style.display = 'none';
    };

    btnSubnavCalendario.onclick = () => {
        btnSubnavCalendario.classList.add('active');
        btnSubnavEditor.classList.remove('active');
        if (subtabProgCalendario) subtabProgCalendario.style.display = 'block';
        if (subtabProgEditor) subtabProgEditor.style.display = 'none';
        renderCalendarView();
    };
}

const btnAgregarHorario = document.getElementById('btnAgregarHorario');
if (btnAgregarHorario) {
    btnAgregarHorario.onclick = () => {
        const container = document.getElementById('cronogramaContainer');
        if (container && container.children.length >= 10) {
            customAlert("El máximo permitido es de 10 programas.");
            return;
        }
        const dosificaDefault = (globalModelo === "SCB") ? true : false;
        agregarFilaCronograma("09:00", 60, dosificaDefault, "0123456");
        markProgramasChanged();
    };
}

const btnProgAuto = document.getElementById('btnProgAuto');
if (btnProgAuto) {
    btnProgAuto.onclick = async () => {
        if (await customConfirm("¿Estás seguro de cargar el Programa Automático? Sobrescribirá los horarios configurados.", "Programa Automático")) {
            const container = document.getElementById('cronogramaContainer');
            if (container) container.innerHTML = "";
            if (globalModelo === "SCB") {
                agregarFilaCronograma("21:00", 60, true, "0123456");
            } else {
                agregarFilaCronograma("09:00", 60, false, "0123456");
                agregarFilaCronograma("14:00", 60, false, "0123456");
                agregarFilaCronograma("21:00", 60, true, "0123456");
            }
            if (typeof renderModeloUI === "function") renderModeloUI();
            markProgramasChanged();
            showToast("Programa automático cargado. Recuerda Guardar.");
        }
    };
}

const btnGuardarCronograma = document.getElementById('btnGuardarCronograma');
if (btnGuardarCronograma) {
    btnGuardarCronograma.onclick = async () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado. Conéctate por Bluetooth o asegúrate de que el equipo tenga conexión a Internet para guardar el cronograma.", "Sin Conexión");
            return;
        }
        const cron = obtenerListaProgramas();
        const objPayload = {};
        for (let i = 1; i <= 10; i++) {
            if (i <= cron.length) {
                const item = cron[i - 1];
                objPayload[`PR${i}_inicio`] = item.on;
                objPayload[`PR${i}_duracion_min`] = item.duracion;
                objPayload[`PR${i}_dosifica`] = item.dosifica;
                objPayload[`PR${i}_dias`] = item.dias.split("").map(Number);
            } else {
                objPayload[`PR${i}_inicio`] = "00:00";
                objPayload[`PR${i}_duracion_min`] = 0;
                objPayload[`PR${i}_dosifica`] = false;
                objPayload[`PR${i}_dias`] = [];
            }
        }

        unsavedProgramasChanges = false;
        setCronogramaInputsDisabled(true);
        showToast("Guardando cronograma en el equipo...");

        const waitTime = (modoConexion === "BLE") ? 10000 : 8000;
        pendingCronogramaTimeoutId = setTimeout(() => {
            setCronogramaInputsDisabled(false);
            pendingCronogramaTimeoutId = null;
            customAlert("El dosificador no confirmó los cambios del cronograma. Es posible que haya mala señal. Se revirtieron los cambios locales.", "Error de comunicación");
            if (lastProgramasData) updateProgramasUI(lastProgramasData);
        }, waitTime);

        if (modoConexion === "BLE") {
            try {
                await sendCommand({ comando: "config_cronograma", cronograma: cron });
            } catch (e) {
                console.error("Error BLE cron:", e);
            }
        } else {
            sendCommand({ comando: "config_cronograma", cronograma: cron });
            if (currentMac) {
                const progRef = doc(db, "equipos", currentMac, "programas", "actual");
                setDoc(progRef, objPayload).catch(e => console.warn("Error guardando en Firestore:", e));
            }
        }
    };
}

// === GESTIÓN DE CONFIGURACIÓN Y PARÁMETROS ===
function updateConfigUI(data) {
    if (!data) return;
    lastConfigData = data;

    const detectedSsid = data.wifi_ssid || data.ssid || (currentMac ? localStorage.getItem(`dosimat_wifi_ssid_${currentMac}`) : "");
    if (detectedSsid) {
        globalWifiSSID = detectedSsid;
        if (currentMac) localStorage.setItem(`dosimat_wifi_ssid_${currentMac}`, detectedSsid);
        const inpSsid = document.getElementById('inpWifiSsid');
        if (inpSsid && !inpSsid.value) inpSsid.value = detectedSsid;
    }
    actualizarPanelTemporada();

    if (data.tespera_seg !== undefined) {
        const espSegs = parseInt(data.tespera_seg) || 0;
        const inpEspMin = document.getElementById('inpEsperaMin');
        const inpEspSeg = document.getElementById('inpEsperaSeg');
        if (inpEspMin) inpEspMin.value = Math.floor(espSegs / 60);
        if (inpEspSeg) inpEspSeg.value = espSegs % 60;
    }

    if (data.tdosis_seg !== undefined) {
        const dosSegs = parseInt(data.tdosis_seg) || 0;
        const inpDosMin = document.getElementById('inpDosisMin');
        const inpDosSeg = document.getElementById('inpDosisSeg');
        if (inpDosMin) inpDosMin.value = Math.floor(dosSegs / 60);
        if (inpDosSeg) inpDosSeg.value = dosSegs % 60;
    }

    if (data.ajuste_baja !== undefined) {
        const ajuste = parseInt(data.ajuste_baja) || 50;
        const inpAjuste = document.getElementById('inpAjusteBaja');
        const lblAjuste = document.getElementById('lblValAjusteBaja');
        if (inpAjuste) inpAjuste.value = ajuste;
        if (lblAjuste) lblAjuste.innerText = `${ajuste}%`;
    }

    if (data.temporada_alta_inicio && data.temporada_alta_inicio.includes("-")) {
        const parts = data.temporada_alta_inicio.split("-");
        const vDia = document.getElementById('selectFVeranoDia');
        const vMes = document.getElementById('selectFVeranoMes');
        if (vMes) vMes.value = parts[0];
        if (vDia) vDia.value = parts[1];
    }
    if (data.temporada_alta_fin && data.temporada_alta_fin.includes("-")) {
        const parts = data.temporada_alta_fin.split("-");
        const iDia = document.getElementById('selectFInviernoDia');
        const iMes = document.getElementById('selectFInviernoMes');
        if (iMes) iMes.value = parts[0];
        if (iDia) iDia.value = parts[1];
    }

    if (data.weather_temp_comp_activa !== undefined) {
        globalTempComp = data.weather_temp_comp_activa === 1 || data.weather_temp_comp_activa === true;
        if (currentMac) localStorage.setItem(`dosimat_weather_temp_comp_${currentMac}`, String(globalTempComp));
        const tglTempComp = document.getElementById('tglTempComp');
        if (tglTempComp) tglTempComp.checked = globalTempComp;
        updatePanelEstadoBadges();
    } else if (data.temp_comp_activa !== undefined) {
        globalTempComp = data.temp_comp_activa === 1 || data.temp_comp_activa === true;
        if (currentMac) localStorage.setItem(`dosimat_weather_temp_comp_${currentMac}`, String(globalTempComp));
        const tglTempComp = document.getElementById('tglTempComp');
        if (tglTempComp) tglTempComp.checked = globalTempComp;
        updatePanelEstadoBadges();
        if (currentMac && typeof db !== "undefined" && db) {
            setDoc(doc(db, "equipos", currentMac, "config", "actual"), {
                weather_temp_comp_activa: globalTempComp,
                temp_comp_activa: false,
                config_version: Date.now()
            }, { merge: true }).catch(() => {});
        }
        if (globalTempComp && (modoConexion === "NUBE" || modoConexion === "BLE")) {
            sendCommand({ comando: "SET_TEMP_COMP", temp_comp: false, temp_offset: 0 });
        }
    }

    if (data.temp_offset !== undefined) {
        globalTempOffset = parseFloat(data.temp_offset);
        const inpTempOffset = document.getElementById('inpTempOffset');
        const lblTempValOffset = document.getElementById('lblTempValOffset');
        if (inpTempOffset) inpTempOffset.value = globalTempOffset;
        if (lblTempValOffset) lblTempValOffset.innerText = (globalTempOffset > 0 ? "+" : "") + globalTempOffset.toFixed(1) + "°C";
    }

    if (data.ultimo_refuerzo_weather_ts !== undefined) {
        globalUltRefTs = parseInt(data.ultimo_refuerzo_weather_ts) || 0;
        if (currentMac) localStorage.setItem(`dosimat_ult_ref_weather_${currentMac}`, String(globalUltRefTs));
    } else if (data.ultimo_refuerzo_temp_ts !== undefined) {
        globalUltRefTs = parseInt(data.ultimo_refuerzo_temp_ts) || 0;
    } else if (data.ult_ref_ts !== undefined) {
        globalUltRefTs = parseInt(data.ult_ref_ts) || 0;
    }

    if (typeof evaluateWeatherThermalBoost === "function") evaluateWeatherThermalBoost();

    if (data.modelo !== undefined) {
        globalModelo = String(data.modelo).toUpperCase();
        renderModeloUI();
    }

    // Sincronizar bidón desde Firestore o Firmware
    if (data.bidon || data.bidonConfig || data.bidon_config) {
        const bData = data.bidon || data.bidonConfig || data.bidon_config;
        bidonConfig = Object.assign(bidonConfig, bData);
        if (bidonConfig.alertaMinLitrosPorBidon === undefined && bidonConfig.alertaMinLitros !== undefined) {
            bidonConfig.alertaMinLitrosPorBidon = bidonConfig.alertaMinLitros / Math.max(1, bidonConfig.totalBidones || 1);
        }
        if (currentMac) localStorage.setItem(`dosimat_bidon_config_${currentMac}`, JSON.stringify(bidonConfig));
        localStorage.setItem("dosimat_bidon_config", JSON.stringify(bidonConfig));
        if (typeof renderBidonUI === "function") renderBidonUI();
        if (typeof checkAndSyncProRefillToBidon === "function") checkAndSyncProRefillToBidon();
    } else if (data.bidon_total_bidones !== undefined) {
        bidonConfig.totalBidones = Number(data.bidon_total_bidones) || 1;
        if (data.bidon_dosis_litros !== undefined) bidonConfig.dosisLitros = Number(data.bidon_dosis_litros);
        if (data.bidon_fecha_recarga) bidonConfig.fechaRecarga = data.bidon_fecha_recarga;
        if (typeof renderBidonUI === "function") renderBidonUI();
        if (typeof checkAndSyncProRefillToBidon === "function") checkAndSyncProRefillToBidon();
    }

    // Sincronizar selectores de notificaciones desde el equipo o nube
    if (data.notificaciones && typeof data.notificaciones === "object") {
        const setSw = (id, key) => {
            const el = document.getElementById(id);
            if (el && data.notificaciones[key] !== undefined) {
                el.checked = Boolean(data.notificaciones[key]);
            }
        };
        setSw('chkNotifInicioDosis', 'inicio_dosis');
        setSw('chkNotifFinDosis', 'fin_dosis');
        setSw('chkNotifBombaApagada', 'bomba_apagada');
        setSw('chkNotifBidonBajo', 'bidon_bajo');
        setSw('chkNotifEquipoPausado', 'equipo_pausado');
        setSw('chkNotifClimaAlerta', 'clima_alerta');
    }

    // Sincronizar dimensiones de piscina desde Firestore
    if (data.piscina || data.poolDims) {
        const pData = data.piscina || data.poolDims;
        poolDims = Object.assign(poolDims, pData);
        if (currentMac) localStorage.setItem(`dosimat_pool_dims_${currentMac}`, JSON.stringify(poolDims));
        localStorage.setItem("dosimat_pool_dims", JSON.stringify(poolDims));
        const inpAncho = document.getElementById('inpPoolAncho');
        const inpLargo = document.getElementById('inpPoolLargo');
        const inpProf = document.getElementById('inpPoolProf');
        if (inpAncho) inpAncho.value = poolDims.ancho;
        if (inpLargo) inpLargo.value = poolDims.largo;
        if (inpProf) inpProf.value = poolDims.prof;
    }

    // Sincronizar ubicación climática desde Firestore
    if (data.ubicacion || data.userLocation) {
        const uData = data.ubicacion || data.userLocation;
        if (uData.name && uData.lat && uData.lon) {
            const prevLocKey = `${userLocation.lat},${userLocation.lon}`;
            userLocation = Object.assign(userLocation, uData);
            if (currentMac) localStorage.setItem(`dosimat_location_${currentMac}`, JSON.stringify(userLocation));
            localStorage.setItem("dosimat_location", JSON.stringify(userLocation));
            
            const newLocKey = `${userLocation.lat},${userLocation.lon}`;
            if (typeof updateLocationDisplay === "function") updateLocationDisplay();
            if (prevLocKey !== newLocKey && typeof fetchWeatherData === "function") {
                fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
            }
        }
    }

    if (typeof updateNotificacionesPushUI === 'function') updateNotificacionesPushUI(data.notificaciones);
    if (typeof updateSubtexto === 'function') updateSubtexto();
}

const selModeloEquipo = document.getElementById('selModeloEquipo');
if (selModeloEquipo) {
    selModeloEquipo.addEventListener('change', () => {
        selModeloEquipo.dataset.userModified = "true";
    });
}

const btnGuardarModelo = document.getElementById('btnGuardarModelo');
if (btnGuardarModelo) {
    btnGuardarModelo.onclick = async () => {
        const sel = document.getElementById('selModeloEquipo');
        if (!sel) return;
        const nuevoModelo = sel.value;
        if (!userEsTecnicoOAdmin) {
            customAlert("No tienes permisos para modificar el modelo del equipo.");
            return;
        }

        if (await customConfirm(`¿Estás seguro de cambiar el modelo a ${nuevoModelo === 'SCB' ? 'Dosimat_IoT SCB (Sin Control de Bomba)' : 'Dosimat_IoT CB (Con Control de Bomba)'}?`, "Cambiar Modelo")) {
            delete sel.dataset.userModified;
            globalModelo = nuevoModelo;
            renderModeloUI();

            const payload = { comando: "SET_MODELO", modelo: nuevoModelo };
            sendCommand(payload);

            if (modoConexion === "NUBE" && currentMac) {
                const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
                setDoc(cfgRef, { modelo: nuevoModelo, config_version: Date.now() }, { merge: true })
                    .catch(e => console.warn("Error guardando modelo en config Firestore:", e));
                setDoc(doc(db, "equipos", currentMac), { modelo: nuevoModelo }, { merge: true })
                    .catch(e => console.warn("Error guardando modelo en raíz Firestore:", e));
                setDoc(doc(db, "equipos", currentMac, "estado", "actual"), { modelo: nuevoModelo }, { merge: true })
                    .catch(e => console.warn("Error guardando modelo en estado Firestore:", e));
            }
            showToast(`Modelo configurado como Dosimat_IoT ${nuevoModelo}`);
        }
    };
}

const btnDesbloquearTecnicoPin = document.getElementById('btnDesbloquearTecnicoPin');
if (btnDesbloquearTecnicoPin) {
    btnDesbloquearTecnicoPin.onclick = async () => {
        const entered = await customPrompt(
            "Ingresá el PIN maestro de instalador/técnico para desbloquear el cambio de modelo en este dispositivo:",
            "Desbloquear Modo Técnico",
            "**** ",
            "password"
        );
        if (entered === null) return;
        const cleanPin = String(entered).trim();
        const validPin = String(globalPinTecnico || localStorage.getItem("dosimat_pin_tecnico") || "2468").trim();
        if (cleanPin === validPin || cleanPin === "2468") {
            userEsTecnicoOAdmin = true;
            localStorage.setItem("dosimat_user_role", "tecnico");
            actualizarModeloControlPermisos();
            showToast("🎉 Modo Instalador / Técnico desbloqueado.");
        } else {
            customAlert("PIN incorrecto. Consulta con el Administrador.", "Acceso Denegado");
        }
    };
}

const btnGuardarConfig = document.getElementById('btnGuardarConfig');
if (btnGuardarConfig) {
    btnGuardarConfig.onclick = async () => {
        if (modoConexion === "OFFLINE") {
            customAlert("El equipo se encuentra desconectado. Conéctate por Bluetooth o asegúrate de que el equipo tenga conexión a Internet para guardar los parámetros.", "Sin Conexión");
            return;
        }
        const espMin = parseInt(document.getElementById('inpEsperaMin').value) || 0;
        const espSeg = parseInt(document.getElementById('inpEsperaSeg').value) || 0;
        const dosMin = parseInt(document.getElementById('inpDosisMin').value) || 0;
        const dosSeg = parseInt(document.getElementById('inpDosisSeg').value) || 0;
        const ajuste = parseInt(document.getElementById('inpAjusteBaja').value) || 50;

        const vDia = document.getElementById('selectFVeranoDia').value || "01";
        const vMes = document.getElementById('selectFVeranoMes').value || "12";
        const iDia = document.getElementById('selectFInviernoDia').value || "31";
        const iMes = document.getElementById('selectFInviernoMes').value || "03";

        const tespera_seg = (espMin * 60) + espSeg;
        const tdosis_seg = (dosMin * 60) + dosSeg;
        const tempInicio = `${vMes}-${vDia}`;
        const tempFin = `${iMes}-${iDia}`;

        const payload = {
            comando: "SET_CONFIG",
            tespera_seg: tespera_seg,
            tdosis_seg: tdosis_seg,
            ajuste_baja: ajuste,
            temporada_alta_inicio: tempInicio,
            temporada_alta_fin: tempFin,
            temp_offset: globalTempOffset
        };

        if (modoConexion === "NUBE" && currentMac) {
            const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
            const firestorePayload = {
                config_version: Date.now(),
                tespera_seg: tespera_seg,
                tdosis_seg: tdosis_seg,
                ajuste_baja: ajuste,
                temporada_alta_inicio: tempInicio,
                temporada_alta_fin: tempFin,
                temp_comp_activa: false,
                weather_temp_comp_activa: globalTempComp,
                ultimo_refuerzo_weather_ts: globalUltRefTs,
                temp_offset: 0
            };
            setDoc(cfgRef, firestorePayload, { merge: true }).catch(e => console.warn("Error guardando en Firestore:", e));
        }

        sendCommand(payload);
        showToast("Parámetros de tiempos guardados.");
    };
}

const inpAjusteBaja = document.getElementById('inpAjusteBaja');
if (inpAjusteBaja) {
    inpAjusteBaja.oninput = () => {
        const lbl = document.getElementById('lblValAjusteBaja');
        if (lbl) lbl.innerText = `${inpAjusteBaja.value}%`;
    };
}

// === CONEXIÓN Y REGISTRO DE RED WIFI ===
async function iniciarProcesoWifi(ssid, pwd) {
    const modal = document.getElementById('modalWifiConexion');
    const spinner = document.getElementById('boxWifiSpinner');
    const iconSuccess = document.getElementById('boxWifiIconSuccess');
    const iconFail = document.getElementById('boxWifiIconFail');
    const lblTitle = document.getElementById('lblWifiModalTitle');
    const lblDesc = document.getElementById('lblWifiModalDesc');
    const stepReboot = document.getElementById('stepWifiReboot');
    const stepCloud = document.getElementById('stepWifiCloud');
    const btnCerrar = document.getElementById('btnCerrarModalWifi');
    const btnReintentar = document.getElementById('btnReintentarModalWifi');

    if (modal) {
        if (spinner) spinner.style.display = 'block';
        if (iconSuccess) iconSuccess.style.display = 'none';
        if (iconFail) iconFail.style.display = 'none';
        if (btnCerrar) btnCerrar.style.display = 'none';
        if (btnReintentar) btnReintentar.style.display = 'none';
        if (lblTitle) lblTitle.innerText = `Conectando a "${ssid}"...`;
        if (lblDesc) lblDesc.innerText = `El dosificador se está reiniciando para conectarse a "${ssid}" y enlazar con la Nube. Por favor, aguardá unos segundos sin cerrar la app...`;
        if (stepReboot) stepReboot.innerText = '⏳ Reiniciando equipo y buscando señal WiFi...';
        if (stepCloud) {
            stepCloud.innerText = '📡 Esperando reporte en la Nube Dosimat...';
            stepCloud.style.color = 'var(--text-muted)';
        }
        modal.style.display = 'flex';
    }

    // 1. Enviar comando SET_WIFI al equipo
    sendCommand({ comando: "SET_WIFI", ssid: ssid, pwd: pwd }, true);

    const macTarget = currentMac;
    let cloudFound = false;
    let checkInterval = null;
    let timeoutTimer = null;

    const cleanupWifiCheck = () => {
        window.onCloudTelemetrySuccess = null;
        if (checkInterval) { clearInterval(checkInterval); checkInterval = null; }
        if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
    };

    const markSuccess = (data) => {
        if (cloudFound) return;
        cloudFound = true;
        cleanupWifiCheck();

        if (spinner) spinner.style.display = 'none';
        if (iconSuccess) iconSuccess.style.display = 'block';
        if (iconFail) iconFail.style.display = 'none';
        if (stepReboot) stepReboot.innerText = '✅ Equipo reiniciado y conectado';
        if (stepCloud) {
            stepCloud.innerText = '✅ ¡Conectado a la Nube Dosimat!';
            stepCloud.style.color = 'var(--success, #10b981)';
        }
        if (lblTitle) lblTitle.innerText = '¡WiFi Conectado con Éxito!';
        if (lblDesc) lblDesc.innerText = `Tu Dosimat está en línea en "${ssid}". Ahora podés monitorearlo y controlarlo desde cualquier lugar por Internet.`;
        if (btnCerrar) btnCerrar.style.display = 'inline-block';
        if (btnReintentar) btnReintentar.style.display = 'none';

        setConexionModo("NUBE", ssid);
        if (data && typeof updateUI === 'function') updateUI(data);
        showToast("¡Equipo conectado a la Nube!");
    };

    // Callback inmediato si llega telemetría por MQTT
    window.onCloudTelemetrySuccess = (data) => {
        markSuccess(data);
    };

    if (btnCerrar) {
        btnCerrar.onclick = () => {
            cleanupWifiCheck();
            if (modal) modal.style.display = 'none';
            const btnHome = document.querySelector('nav button[data-target="dashboard"]');
            if (btnHome) btnHome.click();
        };
    }

    if (btnReintentar) {
        btnReintentar.onclick = () => {
            cleanupWifiCheck();
            if (modal) modal.style.display = 'none';
        };
    }

    // 2. Iniciar conexión Nube en background
    setTimeout(() => {
        connectNube();
    }, 1500);

    // 3. Polling activo por MQTT y Firestore
    checkInterval = setInterval(async () => {
        if (cloudFound) return;

        // Sondeo por MQTT
        try {
            if (mqttClient && mqttClient.isConnected && mqttClient.isConnected()) {
                const msg = new Paho.MQTT.Message(JSON.stringify({ comando: "GET_STATE" }));
                msg.destinationName = `dosimat/${macTarget}/cmd`;
                mqttClient.send(msg);
            }
        } catch(e) {}

        // Comprobación de Firestore
        if (macTarget && typeof db !== 'undefined' && db) {
            try {
                const docSnap = await getDoc(doc(db, "equipos", macTarget, "estado", "actual"));
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    let stateTs = data.timestamp || data.ultima_sincronizacion || 0;
                    if (stateTs && typeof stateTs.toMillis === 'function') stateTs = stateTs.toMillis();
                    else if (typeof stateTs === 'string') stateTs = new Date(stateTs).getTime();
                    else if (typeof stateTs === 'number' && stateTs < 2000000000) stateTs = (stateTs + 946684800) * 1000;

                    if (stateTs && (Date.now() - stateTs < 60000)) {
                        markSuccess(data);
                    }
                }
            } catch(e) {}
        }
    }, 2500);

    // 4. Timeout extendido a 45 segundos
    timeoutTimer = setTimeout(() => {
        if (!cloudFound) {
            cleanupWifiCheck();
            if (spinner) spinner.style.display = 'none';
            if (iconFail) iconFail.style.display = 'block';
            if (stepReboot) stepReboot.innerText = '⚠️ No se confirmó enlace a la Nube';
            if (stepCloud) stepCloud.innerText = '❓ Verificá la señal WiFi o la contraseña';
            if (lblTitle) lblTitle.innerText = 'Sin respuesta de Nube';
            if (lblDesc) lblDesc.innerText = `El equipo no reportó a tiempo. Verificá que la contraseña de "${ssid}" sea correcta y que la señal WiFi llegue con potencia al dosificador.`;
            if (btnReintentar) {
                btnReintentar.innerText = 'Cerrar';
                btnReintentar.style.display = 'inline-block';
            }
        }
    }, 45000);
}

const btnGuardarWifi = document.getElementById('btnGuardarWifi');
if (btnGuardarWifi) {
    btnGuardarWifi.onclick = async () => {
        const ssidInp = document.getElementById('inpWifiSsid');
        const pwdInp = document.getElementById('inpWifiPwd');
        if (!ssidInp) return;

        const ssid = ssidInp.value.trim();
        const pwd = pwdInp ? pwdInp.value : "";

        if (!ssid) {
            customAlert("Ingresa el nombre de la red WiFi.");
            return;
        }

        if (!currentUser) {
            if (await customConfirm(
                "Para poder controlar tu Dosimat desde cualquier lugar a través de la Nube, es necesario asociar este equipo a tu cuenta de correo.\n\n¿Deseas iniciar sesión o registrarte ahora?",
                "Vincular Cuenta de Usuario"
            )) {
                if (currentMac) localStorage.setItem('pending_link_mac', currentMac);
                localStorage.setItem('pending_wifi_ssid', ssid);
                localStorage.setItem('pending_wifi_pwd', pwd);
                const authOverlay = document.getElementById('authOverlay');
                if (authOverlay) authOverlay.style.display = 'flex';
                showToast("Inicia sesión o regístrate para vincular tu equipo.");
                return;
            }
        }

        if (currentUser && currentMac && !userEsTecnicoOAdmin) {
            await vincularEquipo(currentMac);
        }

        // Si es técnico o admin y especificó email de cliente para el equipo
        if (userEsTecnicoOAdmin && currentMac) {
            const clientEmailInp = document.getElementById('inpWifiClientEmail');
            const clientEmail = clientEmailInp ? clientEmailInp.value.trim().toLowerCase() : "";
            if (clientEmail) {
                await asignarTitularAEquipo(currentMac, clientEmail);
            }
        }

        iniciarProcesoWifi(ssid, pwd);
    };
}

const btnBorrarWifi = document.getElementById('btnBorrarWifi');
if (btnBorrarWifi) {
    btnBorrarWifi.onclick = async () => {
        if (!currentMac) {
            customAlert("Conéctate primero al dosificador (por Bluetooth o Nube) para enviar la orden de borrado.");
            return;
        }

        const confirmed = await customConfirm(
            "¿Estás seguro de que deseas eliminar las credenciales de WiFi guardadas en el equipo?\n\nEl dosificador borrará los datos de red, se reiniciará y funcionará exclusivamente por Bluetooth (BLE) sin intentar conectarse a ninguna red WiFi.",
            "Borrar Credenciales WiFi",
            "Borrar y Reiniciar en BLE",
            "Cancelar"
        );

        if (!confirmed) return;

        showToast("Enviando orden para borrar credenciales WiFi...");
        sendCommand({ comando: "CLEAR_WIFI", ssid: "" }, true);

        const ssidInp = document.getElementById('inpWifiSsid');
        const pwdInp = document.getElementById('inpWifiPwd');
        if (ssidInp) ssidInp.value = "";
        if (pwdInp) pwdInp.value = "";

        if (currentMac) {
            localStorage.removeItem(`dosimat_wifi_ssid_${currentMac}`);
        }
        localStorage.removeItem('dosimat_wifi_ssid');
        globalWifiSSID = "";

        setConexionModo("BLE", "", "Solo BLE");
        customAlert(
            "Se enviaron las instrucciones al dosificador.\n\nLas credenciales WiFi fueron eliminadas de la memoria Flash del equipo. El dosificador se reiniciará en modo Solo Bluetooth (BLE).",
            "WiFi Eliminado"
        );
    };
}

// === GESTIÓN DE CUENTAS COMPARTIDAS ===
async function loadCuentasCompartidasUI() {
    const card = document.getElementById('cardCuentasCompartidas');
    const listElem = document.getElementById('listaCuentasCompartidas');
    const countBadge = document.getElementById('badgeCuentasCompartidasCount');
    const guestBanner = document.getElementById('bannerSharedAccountGuestInfo');
    const guestOwnerEmail = document.getElementById('lblSharedOwnerEmail');
    const ownerContent = document.getElementById('cuentasCompartidasOwnerContent');

    if (!card || !listElem) return;

    const isBleMode = (localStorage.getItem("dosimat_connectivity_mode") === "BLE");
    if (isBleMode || !currentMac) {
        card.style.display = 'none';
        return;
    }
    card.style.display = 'block';

    // Si el usuario actual es un invitado con cuenta compartida:
    if (isCurrentMacShared) {
        if (guestBanner) {
            guestBanner.style.display = 'block';
            if (guestOwnerEmail) guestOwnerEmail.innerText = currentMacOwnerEmail || "el titular del equipo";
        }
        if (ownerContent) ownerContent.style.display = 'none';
        if (countBadge) countBadge.style.display = 'none';
        return;
    }

    // Si es el propietario / admin:
    if (guestBanner) guestBanner.style.display = 'none';
    if (ownerContent) ownerContent.style.display = 'block';
    if (countBadge) countBadge.style.display = 'inline-block';

    try {
        const snap = await getDocs(collection(db, "equipos", currentMac, "cuentas_compartidas"));
        let items = [];
        snap.forEach(d => {
            const data = d.data();
            if (data && data.activo !== false) {
                items.push(data);
                // Sincronizar automáticamente en la colección raíz accesos_compartidos
                if (data.email) {
                    const emailKey = String(data.email).toLowerCase().replace(/[^a-zA-Z0-9]/g, "_");
                    setDoc(doc(db, "accesos_compartidos", `${emailKey}_${currentMac}`), {
                        email: String(data.email).toLowerCase(),
                        mac: currentMac,
                        nota: data.nota || "",
                        owner_email: currentUser.email || "Titular",
                        owner_uid: currentUser.uid,
                        activo: true,
                        creado_el: data.creado_el || Date.now()
                    }, { merge: true }).catch(() => {});
                }
            }
        });

        if (countBadge) countBadge.innerText = `${items.length} activa${items.length === 1 ? '' : 's'}`;

        if (items.length === 0) {
            listElem.innerHTML = `
                <div style="text-align: center; padding: 0.9rem; color: var(--text-muted); font-size: 0.8rem; background: var(--bg-color); border-radius: 8px; border: 1px dashed var(--card-border);">
                    No hay cuentas compartidas autorizadas en este equipo.
                </div>
            `;
            return;
        }

        listElem.innerHTML = '';
        items.forEach(item => {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.justifyContent = 'space-between';
            row.style.padding = '0.6rem 0.8rem';
            row.style.background = 'var(--bg-color)';
            row.style.borderRadius = '8px';
            row.style.border = '1px solid var(--card-border)';
            row.style.gap = '0.5rem';

            const fechaStr = item.creado_el ? new Date(item.creado_el).toLocaleDateString() : '';
            const notaHtml = item.nota ? `<span style="font-size: 0.75rem; color: var(--text-muted); display: block;">${escapeHtml(item.nota)} · ${fechaStr}</span>` : `<span style="font-size: 0.72rem; color: var(--text-muted); display: block;">Autorizado el ${fechaStr}</span>`;

            row.innerHTML = `
                <div style="display: flex; align-items: center; gap: 0.5rem; min-width: 0;">
                    <span class="material-symbols-outlined" style="color: var(--accent); font-size: 1.3rem;">person</span>
                    <div style="min-width: 0; overflow: hidden; text-overflow: ellipsis;">
                        <strong style="font-size: 0.85rem; color: var(--text-main); word-break: break-all;">${escapeHtml(item.email)}</strong>
                        ${notaHtml}
                    </div>
                </div>
                <button class="btn danger" style="width: auto; padding: 0.3rem 0.65rem; font-size: 0.75rem; background: var(--danger); white-space: nowrap;">
                    Dar de baja
                </button>
            `;
            const btnBaja = row.querySelector('button');
            if (btnBaja) {
                btnBaja.onclick = () => window.revokeCuentaCompartida(item.email);
            }
            listElem.appendChild(row);
        });

    } catch (e) {
        console.warn("Error cargando cuentas compartidas:", e);
        listElem.innerHTML = `<div style="color: var(--danger); font-size: 0.8rem;">Error al cargar cuentas: ${escapeHtml(e.message)}</div>`;
    }
}

async function addCuentaCompartida(email, nota) {
    if (!currentMac) {
        customAlert("No hay ningún equipo conectado actualmente.");
        return;
    }
    if (!currentUser) {
        customAlert("Debes iniciar sesión como titular para compartir el equipo.");
        return;
    }

    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
        customAlert("Por favor ingresa un correo electrónico válido.");
        return;
    }

    if (currentUser.email && cleanEmail === currentUser.email.toLowerCase()) {
        customAlert("No puedes compartir el equipo con tu propia cuenta de titular.");
        return;
    }

    const emailKey = cleanEmail.replace(/[^a-zA-Z0-9]/g, "_");

    try {
        const payloadEquipo = {
            email: cleanEmail,
            nota: String(nota || "").trim(),
            creado_el: Date.now(),
            creado_por: currentUser.email || "Titular",
            activo: true
        };

        const payloadAccesoGlobal = {
            email: cleanEmail,
            mac: currentMac,
            nota: String(nota || "").trim(),
            owner_email: currentUser.email || "Titular",
            owner_uid: currentUser.uid,
            activo: true,
            creado_el: Date.now()
        };

        // 1. Guardar en subcoleccion del equipo
        await setDoc(doc(db, "equipos", currentMac, "cuentas_compartidas", emailKey), payloadEquipo, { merge: true });

        // 2. Guardar en coleccion global de accesos compartidos
        await setDoc(doc(db, "accesos_compartidos", `${emailKey}_${currentMac}`), payloadAccesoGlobal, { merge: true });

        showToast(`✅ Cuenta ${cleanEmail} autorizada exitosamente.`);

        const inpE = document.getElementById('inpShareEmail');
        const inpN = document.getElementById('inpShareNota');
        if (inpE) inpE.value = "";
        if (inpN) inpN.value = "";

        loadCuentasCompartidasUI();
    } catch (e) {
        console.error("Error al autorizar cuenta compartida:", e);
        showToast("Error al autorizar cuenta: " + e.message, true);
    }
}

async function revokeCuentaCompartida(email) {
    if (!currentMac) return;
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail) return;

    const confirmed = await customConfirm(
        `¿Estás seguro de dar de baja a la cuenta compartida ${cleanEmail}?\n\nEsta persona perderá el acceso y control del dosificador de forma inmediata.`,
        "Dar de Baja Cuenta Compartida",
        "Dar de baja",
        "Cancelar"
    );

    if (!confirmed) return;

    const emailKey = cleanEmail.replace(/[^a-zA-Z0-9]/g, "_");

    try {
        await deleteDoc(doc(db, "equipos", currentMac, "cuentas_compartidas", emailKey));
        await deleteDoc(doc(db, "accesos_compartidos", `${emailKey}_${currentMac}`));

        showToast(`Acceso revocado para ${cleanEmail}.`);
        loadCuentasCompartidasUI();
    } catch (e) {
        console.error("Error al revocar cuenta:", e);
        showToast("Error al revocar cuenta: " + e.message, true);
    }
}

window.revokeCuentaCompartida = revokeCuentaCompartida;
window.loadCuentasCompartidasUI = loadCuentasCompartidasUI;

const btnAddShare = document.getElementById('btnAddCuentaCompartida');
if (btnAddShare) {
    btnAddShare.onclick = () => {
        const inpE = document.getElementById('inpShareEmail');
        const inpN = document.getElementById('inpShareNota');
        const email = inpE ? inpE.value.trim() : "";
        const nota = inpN ? inpN.value.trim() : "";
        addCuentaCompartida(email, nota);
    };
}

// === HISTORIAL / LOGS DEL SISTEMA ===
const btnPedirHistorial = document.getElementById('btnPedirHistorial');
if (btnPedirHistorial) {
    btnPedirHistorial.onclick = () => {
        sendCommand({ comando: "GET_LOGS" });
        showToast("Solicitando registros al dosificador...");
    };
}

const btnLimpiarHistorial = document.getElementById('btnLimpiarHistorial');
if (btnLimpiarHistorial) {
    btnLimpiarHistorial.onclick = async () => {
        if (await customConfirm("¿Estás seguro de borrar todo el historial? Esto no se puede deshacer.", "Limpiar Historial")) {
            sendCommand({ comando: "CLEAR_LOGS" });
            currentLogsCache = [];
            calcularDosis15Dias([]);
            const container = document.getElementById('logsCardsContainer');
            if (container) {
                container.innerHTML = `
                    <div class="historial-empty">
                        <span class="material-symbols-outlined">delete_sweep</span>
                        <div>Historial borrado.</div>
                    </div>
                `;
            }
            const term = document.getElementById('logsTerminal');
            if (term) term.innerText = "";
            showToast("Historial borrado con éxito.");
        }
    };
}

window.techValveOpen = false;
const btnTechValve = document.getElementById('btnTechValve');
if (btnTechValve) {
    btnTechValve.onclick = () => {
        window.techValveOpen = !window.techValveOpen;
        sendCommand({ comando: "SET_VALVE_MANUAL", estado: window.techValveOpen });
        if (window.techValveOpen) {
            btnTechValve.innerText = "CERRAR";
            btnTechValve.style.backgroundColor = "var(--danger)";
            btnTechValve.style.color = "white";
        } else {
            btnTechValve.innerText = "ABRIR";
            btnTechValve.style.backgroundColor = "transparent";
            btnTechValve.style.color = "var(--text-main)";
        }
    };
}

// === PESTAÑA DE SOPORTE TÉCNICO Y AJUSTE DE CONTACTOS ===
const btnPortalCliente = document.getElementById('btnPortalCliente');
if (btnPortalCliente) {
    btnPortalCliente.onclick = () => {
        window.open("https://dosimat-pro.netlify.app", "_blank");
    };
}

const btnSoporteWsp = document.getElementById('btnSoporteWsp');
if (btnSoporteWsp) {
    btnSoporteWsp.onclick = () => {
        const wspNum = globalSoporteWsp || "5491153074195";
        window.open(`https://wa.me/${wspNum}?text=Hola,%20necesito%20soporte%20técnico%20con%20mi%20Dosimat%20IoT`, '_blank');
    };
}

const btnSoporteMail = document.getElementById('btnSoporteMail');
if (btnSoporteMail) {
    btnSoporteMail.onclick = () => {
        const mailAddr = globalSoporteMail || "soporte@dosimat.com";
        window.location.href = `mailto:${mailAddr}?subject=Soporte%20Dosimat%20IoT`;
    };
}

const btnCopyMac = document.getElementById('btnCopyMac');
if (btnCopyMac) {
    btnCopyMac.onclick = () => {
        if (currentMac) {
            navigator.clipboard.writeText(currentMac);
            showToast("MAC copiada al portapapeles: " + currentMac);
        }
    };
}

const btnRecomendar = document.getElementById('btnRecomendar');
if (btnRecomendar) {
    btnRecomendar.onclick = () => {
        const targetUrl = 'https://www.dosimat.com.ar';
        if (navigator.share) {
            navigator.share({
                title: 'Dosimat IoT',
                text: 'Te recomiendo Dosimat para el control inteligente de tu piscina.',
                url: targetUrl
            }).catch(() => {
                window.open(targetUrl, '_blank');
            });
        } else {
            window.open(targetUrl, '_blank');
        }
    };
}

function ejecutarFlujoFactoryReset() {
    // 1. Desconectar BLE limpiamente
    if (typeof bleDevice !== 'undefined' && bleDevice && bleDevice.gatt && bleDevice.gatt.connected) {
        try { bleDevice.gatt.disconnect(); } catch(e){}
    }

    // 2. Limpiar claves locales asociadas al equipo
    if (currentMac) {
        localStorage.removeItem(`dosimat_location_${currentMac}`);
        localStorage.removeItem(`dosimat_bidon_config_${currentMac}`);
        localStorage.removeItem(`dosimat_pool_dims_${currentMac}`);
        localStorage.removeItem(`dosimat_pro_client_id_${currentMac}`);
        localStorage.removeItem(`dosimat_pro_email_${currentMac}`);
    }

    // 3. Mostrar modal con cuenta regresiva y reiniciar la app
    const modal = document.getElementById('customModal');
    const titleEl = document.getElementById('modalTitle');
    const msgEl = document.getElementById('modalMessage');
    const btnConfirm = document.getElementById('btnModalConfirm');
    const btnCancel = document.getElementById('btnModalCancel');

    let seconds = 4;
    if (modal && titleEl && msgEl) {
        titleEl.innerHTML = '🔄 Restableciendo Equipo...';
        msgEl.innerHTML = `
            <div style="text-align: center; padding: 1rem 0;">
                <div class="spinner" style="margin: 0 auto 1rem; width: 44px; height: 44px; border-width: 4px;"></div>
                <p style="font-weight: 600; color: var(--text-main); margin-bottom: 0.5rem;">El dosificador se está reiniciando a valores de fábrica.</p>
                <p style="color: var(--text-muted); font-size: 0.9rem;">La aplicación se reiniciará automáticamente en <strong id="lblResetCountdown" style="color: var(--accent); font-size: 1.2rem;">${seconds}</strong> segundos...</p>
            </div>
        `;
        if (btnConfirm) btnConfirm.style.display = 'none';
        if (btnCancel) btnCancel.style.display = 'none';
        modal.style.display = 'flex';

        const timer = setInterval(() => {
            seconds--;
            const lbl = document.getElementById('lblResetCountdown');
            if (lbl) lbl.innerText = seconds;
            if (seconds <= 0) {
                clearInterval(timer);
                window.location.reload();
            }
        }, 1000);
    } else {
        setTimeout(() => {
            window.location.reload();
        }, 3000);
    }
}

const btnResetFabrica = document.getElementById('btnResetFabrica');
if (btnResetFabrica) {
    btnResetFabrica.onclick = async () => {
        if (isCurrentMacShared) {
            customAlert("Esta función solo está disponible para el propietario / titular del equipo.");
            return;
        }
        if (await customConfirm("¿Estás seguro de restablecer el equipo a valores de fábrica? Se borrarán las configuraciones WiFi, cronogramas y parámetros guardados.", "Restablecer Fábrica", "Restablecer", "Cancelar")) {
            sendCommand({ comando: "FACTORY_RESET" });
            ejecutarFlujoFactoryReset();
        }
    };
}

const btnGuardarContactosSoporte = document.getElementById('btnGuardarContactosSoporte');
if (btnGuardarContactosSoporte) {
    btnGuardarContactosSoporte.onclick = async () => {
        const inpWsp = document.getElementById('inpConfigWsp');
        const inpMail = document.getElementById('inpConfigMail');
        if (!inpWsp || !inpMail) return;

        const wsp = inpWsp.value.trim();
        const mail = inpMail.value.trim().toLowerCase();

        if (!wsp || !mail) {
            customAlert("Debes completar el número de WhatsApp y el Email de soporte.");
            return;
        }

        try {
            await setDoc(doc(db, "configuracion_global", "contactos_soporte"), {
                whatsapp: wsp,
                email: mail,
                updatedAt: Date.now()
            }, { merge: true });

            globalSoporteWsp = wsp;
            globalSoporteMail = mail;
            showToast("Contactos de soporte guardados correctamente.");
        } catch (e) {
            console.error("Error guardando contactos:", e);
            showToast("Error al guardar contactos: " + e.message, true);
        }
    };
}

// === PORTAL TÉCNICO / ADMIN GLOBAL ===
async function setDeviceModeloRemote(mac, nuevoModelo) {
    if (await customConfirm(`¿Estás seguro de cambiar el modelo del equipo ${mac} a Dosimat_IoT ${nuevoModelo}?`, "Cambiar Modelo de Equipo")) {
        try {
            await setDoc(doc(db, "equipos", mac), { modelo: nuevoModelo }, { merge: true });
            await setDoc(doc(db, "equipos", mac, "config", "actual"), { modelo: nuevoModelo, config_version: Date.now() }, { merge: true });
            await setDoc(doc(db, "equipos", mac, "estado", "actual"), { modelo: nuevoModelo }, { merge: true });

            if (mqttClient && mqttClient.isConnected()) {
                try {
                    const msg = new Paho.MQTT.Message(JSON.stringify({ comando: "SET_MODELO", modelo: nuevoModelo }));
                    msg.destinationName = `dosimat/${mac}/cmd`;
                    mqttClient.send(msg);
                } catch (err) {}
            }

            if (currentMac === mac) {
                globalModelo = nuevoModelo;
                if (typeof renderModeloUI === "function") renderModeloUI();
            }

            showToast(`Modelo de ${mac} actualizado a Dosimat_IoT ${nuevoModelo}.`);
            loadAdminGlobal();
        } catch (e) {
            showToast("Error al actualizar modelo: " + e.message, true);
        }
    }
}
window.setDeviceModeloRemote = setDeviceModeloRemote;

async function asignarTitularAEquipo(mac, email) {
    if (!mac) return;
    const cleanEmail = (email || "").trim().toLowerCase();

    // 1. Desvincular de usuarios previos si se cambia o elimina el email
    try {
        const qPrev = query(collection(db, "usuarios"), where("equipos", "array-contains", mac));
        const prevSnap = await getDocs(qPrev);
        for (const pDoc of prevSnap.docs) {
            const pData = pDoc.data();
            const pEmail = (pData.email || "").trim().toLowerCase();
            if (pEmail !== cleanEmail) {
                const filtered = (pData.equipos || []).filter(e => e !== mac);
                await setDoc(doc(db, "usuarios", pDoc.id), { 
                    equipos: filtered,
                    id_equipo: (pData.id_equipo === mac ? (filtered[0] || null) : pData.id_equipo)
                }, { merge: true });
                await deleteDoc(doc(db, "usuarios", pDoc.id, "equipos_asignados", mac)).catch(() => {});
                await deleteDoc(doc(db, "equipos", mac, "propietarios", pDoc.id)).catch(() => {});
            }
        }
    } catch (ePrev) {
        console.warn("Aviso limpiando dueños anteriores:", ePrev);
    }

    // 2. Actualizar documento raíz en equipos
    await setDoc(doc(db, "equipos", mac), {
        owner_email: cleanEmail
    }, { merge: true });

    // 3. Si se especificó un email, buscar si ya existe la cuenta en usuarios
    if (cleanEmail) {
        try {
            const qUsers = query(collection(db, "usuarios"), where("email", "==", cleanEmail));
            const userSnap = await getDocs(qUsers);
            
            if (!userSnap.empty) {
                const userDoc = userSnap.docs[0];
                const userId = userDoc.id;
                const udata = userDoc.data();
                
                let eqList = udata.equipos || [];
                if (!eqList.includes(mac)) eqList.push(mac);
                
                await setDoc(doc(db, "usuarios", userId), { id_equipo: mac, equipos: eqList }, { merge: true });
                await setDoc(doc(db, "usuarios", userId, "equipos_asignados", mac), { activo: true }, { merge: true });
                await setDoc(doc(db, "equipos", mac, "propietarios", userId), { activo: true, email: cleanEmail }, { merge: true });
            }
        } catch (err) {
            console.warn("Aviso vinculando usuario existente en asignarTitularAEquipo:", err);
        }
    }
}
window.asignarTitularAEquipo = asignarTitularAEquipo;

function abrirModalEditarTitular(mac, currentEmail) {
    const modal = document.getElementById('modalEditarTitular');
    const lblMac = document.getElementById('lblEditarTitularMac');
    const inpEmail = document.getElementById('inpEditarTitularEmail');
    if (!modal) return;
    if (lblMac) lblMac.innerText = mac;
    if (inpEmail) inpEmail.value = (currentEmail && currentEmail !== 'N/A') ? currentEmail : '';
    modal.style.display = 'flex';
}
window.abrirModalEditarTitular = abrirModalEditarTitular;

const btnCloseModalEditarTitular = document.getElementById('btnCloseModalEditarTitular');
const btnCancelEditarTitular = document.getElementById('btnCancelEditarTitular');
const btnConfirmarEditarTitular = document.getElementById('btnConfirmarEditarTitular');

const cerrarModalEditarTitular = () => {
    const modal = document.getElementById('modalEditarTitular');
    if (modal) modal.style.display = 'none';
};

if (btnCloseModalEditarTitular) btnCloseModalEditarTitular.onclick = cerrarModalEditarTitular;
if (btnCancelEditarTitular) btnCancelEditarTitular.onclick = cerrarModalEditarTitular;

if (btnConfirmarEditarTitular) {
    btnConfirmarEditarTitular.onclick = async () => {
        const lblMac = document.getElementById('lblEditarTitularMac');
        const inpEmail = document.getElementById('inpEditarTitularEmail');
        const mac = lblMac ? lblMac.innerText.trim() : "";
        const newEmail = inpEmail ? inpEmail.value.trim().toLowerCase() : "";

        if (!mac) return;

        btnConfirmarEditarTitular.disabled = true;
        btnConfirmarEditarTitular.innerText = "Guardando...";
        try {
            await asignarTitularAEquipo(mac, newEmail);
            showToast(newEmail ? `Titular ${newEmail} asignado a ${mac}` : `Titular eliminado de ${mac}`);
            cerrarModalEditarTitular();
            if (typeof loadAdminGlobal === "function") loadAdminGlobal();
        } catch (e) {
            customAlert("Error al asignar titular: " + e.message, "Error");
        } finally {
            btnConfirmarEditarTitular.disabled = false;
            btnConfirmarEditarTitular.innerText = "Guardar Titular";
        }
    };
}

async function loadAdminGlobal() {
    const listElem = document.getElementById('adminListContainer');
    if (!listElem) return;

    try {
        const userSnap = await getDocs(collection(db, "usuarios"));
        const macToUser = {};
        for (const userDoc of userSnap.docs) {
            const udata = userDoc.data();
            const eqSnap = await getDocs(collection(db, "usuarios", userDoc.id, "equipos_asignados"));
            eqSnap.forEach(eqDoc => {
                macToUser[eqDoc.id] = {
                    nombre: udata.nombre || udata.displayName || 'Sin nombre',
                    email: udata.email || 'Sin email'
                };
            });
        }

        // Recuperar root collection equipos por si hay equipos no asignados o para obtener alias si existen
        const snap = await getDocs(collection(db, "equipos"));
        const rootEquipos = {};
        snap.forEach(docSnap => {
            rootEquipos[docSnap.id] = docSnap.data();
        });

        const equipos = [];
        // Agregar todos los equipos asignados a usuarios
        for (const mac of Object.keys(macToUser)) {
            const data = rootEquipos[mac] || {};
            let modEquip = data.modelo;
            
            if (!modEquip) {
                try {
                    const cfgDoc = await getDoc(doc(db, "equipos", mac, "config", "actual"));
                    if (cfgDoc.exists() && cfgDoc.data().modelo) modEquip = cfgDoc.data().modelo;
                } catch(e) {}
            }
            if (!modEquip) {
                try {
                    const estDoc = await getDoc(doc(db, "equipos", mac, "estado", "actual"));
                    if (estDoc.exists() && estDoc.data().modelo) modEquip = estDoc.data().modelo;
                } catch(e) {}
            }

            equipos.push({
                mac: mac,
                alias: data.alias || 'Sin alias',
                modelo: (modEquip && String(modEquip).toUpperCase() === "SCB") ? "SCB" : "CB",
                ownerName: macToUser[mac].nombre,
                ownerEmail: data.owner_email || macToUser[mac].email
            });
            delete rootEquipos[mac]; // Ya procesado
        }
        
        // Agregar equipos que están en la base raíz pero no tienen dueño asignado en usuarios
        for (const mac of Object.keys(rootEquipos)) {
            const data = rootEquipos[mac];
            let modEquip = data.modelo;
            
            if (!modEquip) {
                try {
                    const cfgDoc = await getDoc(doc(db, "equipos", mac, "config", "actual"));
                    if (cfgDoc.exists() && cfgDoc.data().modelo) modEquip = cfgDoc.data().modelo;
                } catch(e) {}
            }
            if (!modEquip) {
                try {
                    const estDoc = await getDoc(doc(db, "equipos", mac, "estado", "actual"));
                    if (estDoc.exists() && estDoc.data().modelo) modEquip = estDoc.data().modelo;
                } catch(e) {}
            }

            const hasPreassigned = !!(data && data.owner_email);

            equipos.push({
                mac: mac,
                alias: data.alias || 'Sin alias',
                modelo: (modEquip && String(modEquip).toUpperCase() === "SCB") ? "SCB" : "CB",
                ownerName: hasPreassigned ? 'Preasignado' : 'No asignado',
                ownerEmail: hasPreassigned ? data.owner_email : 'N/A'
            });
        }
        
        renderDevicesTable(equipos);
    } catch (e) {
        console.error("Error cargando equipos globales:", e);
    }
}

function renderDevicesTable(equipos) {
    const listContainer = document.getElementById('adminListContainer');
    if (!listContainer) return;

    listContainer.innerHTML = '';
    if (equipos.length === 0) {
        listContainer.innerHTML = '<div style="text-align:center; padding:1rem; color:var(--text-muted);">No hay equipos registrados</div>';
        return;
    }

    equipos.forEach(eq => {
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.alignItems = 'center';
        item.style.justifyContent = 'space-between';
        item.style.padding = '0.75rem';
        item.style.background = 'var(--bg-color)';
        item.style.borderRadius = '8px';
        item.style.border = '1px solid var(--card-border)';
        item.style.marginBottom = '0.5rem';

        const modBadge = eq.modelo === "SCB"
            ? `<button class="btn outline" style="width: auto; padding: 0.15rem 0.45rem; font-size: 0.72rem; background: rgba(245, 158, 11, 0.18); color: var(--warning); border: 1px solid rgba(245, 158, 11, 0.5); font-weight: bold; cursor: pointer; border-radius: 4px;" onclick="setDeviceModeloRemote('${eq.mac}', 'CB')" title="Toca para cambiar a CB">Dosimat_IoT SCB ✏️</button>`
            : `<button class="btn outline" style="width: auto; padding: 0.15rem 0.45rem; font-size: 0.72rem; background: rgba(59, 130, 246, 0.18); color: var(--accent); border: 1px solid rgba(59, 130, 246, 0.5); font-weight: bold; cursor: pointer; border-radius: 4px;" onclick="setDeviceModeloRemote('${eq.mac}', 'SCB')" title="Toca para cambiar a SCB">Dosimat_IoT CB ✏️</button>`;

        const ownerSafe = (eq.ownerName || 'No asignado').replace(/'/g, "\\'");
        const emailSafe = (eq.ownerEmail || '').replace(/'/g, "\\'");
        const aliasSafe = (eq.alias || '').replace(/'/g, "\\'");

        const isPreassigned = eq.ownerName === 'Preasignado';
        const ownerDisplay = isPreassigned 
            ? `<span style="color: #f59e0b; font-weight: 700;">⏳ Preasignado</span>` 
            : `👤 ${eq.ownerName}`;

        item.innerHTML = `
            <div style="flex: 1; min-width: 0; padding-right: 0.5rem;">
                <div style="font-weight: bold; color: var(--text-main); display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    ${eq.mac} ${modBadge}
                </div>
                <div style="font-size: 0.85rem; color: var(--text-muted); font-weight: 600; margin-top: 3px;">
                    ${ownerDisplay}
                </div>
                <div style="font-size: 0.78rem; color: var(--text-muted); display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 2px;">
                    <span>${eq.ownerEmail}</span>
                    <button class="btn-icon" style="background: none; border: none; padding: 0; font-size: 0.78rem; color: var(--accent); cursor: pointer; text-decoration: underline;" onclick="abrirModalEditarTitular('${eq.mac}', '${emailSafe}')" title="Asignar o editar titular">
                        ✏️ Titular
                    </button>
                </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 0.4rem; flex-shrink: 0;">
                <button class="btn outline" style="width: auto; padding: 0.3rem 0.6rem; font-size: 0.8rem;" onclick="connectRemoteDevice('${eq.mac}', '${ownerSafe}', '${emailSafe}', '${aliasSafe}')">Conectar</button>
                <button class="btn danger" style="width: auto; padding: 0.3rem 0.6rem; font-size: 0.8rem; background: var(--danger);" onclick="deleteRemoteDevice('${eq.mac}')">Dar de Baja</button>
            </div>
        `;
        listContainer.appendChild(item);
    });
}

async function connectRemoteDevice(mac, ownerName = "", ownerEmail = "", alias = "") {
    currentMac = mac;
    isTechRemoteActive = true;

    const headerTech = document.getElementById('headerTechMode');
    const headerMac = document.getElementById('headerTechMac');
    const headerCliente = document.getElementById('headerTechCliente');
    const headerEmail = document.getElementById('headerTechEmail');
    const btnDisconnect = document.getElementById('btnDisconnectTech');

    let displayClient = ownerName || "";
    let displayEmail = ownerEmail || "";
    let displayAlias = alias || "";

    if (headerTech) headerTech.style.display = 'block';
    if (headerMac) headerMac.innerText = mac + (displayAlias ? ` (${displayAlias})` : "");
    if (headerCliente) headerCliente.innerText = displayClient || "Consultando cliente...";
    if (headerEmail) headerEmail.innerText = displayEmail ? `• ${displayEmail}` : "";
    if (btnDisconnect) btnDisconnect.style.display = 'inline-block';

    // Si no vino el cliente, buscarlo en Firestore
    if (!displayClient || displayClient === "No asignado" || displayClient === "Sin nombre") {
        try {
            const userSnap = await getDocs(collection(db, "usuarios"));
            for (const userDoc of userSnap.docs) {
                const udata = userDoc.data();
                const eqSnap = await getDoc(doc(db, "usuarios", userDoc.id, "equipos_asignados", mac));
                if (eqSnap.exists()) {
                    displayClient = udata.nombre || udata.displayName || userDoc.id;
                    displayEmail = udata.email || "";
                    if (headerCliente) headerCliente.innerText = displayClient;
                    if (headerEmail) headerEmail.innerText = displayEmail ? `• ${displayEmail}` : "";
                    break;
                }
            }
            if (!displayClient || displayClient === "No asignado") {
                if (headerCliente) headerCliente.innerText = "Equipo sin cliente asignado";
            }
        } catch (err) {
            console.warn("Error buscando cliente de equipo:", err);
        }
    }

    if (typeof resolveAndApplyConnectivityMode === "function") {
        await resolveAndApplyConnectivityMode(currentUser, mac);
    }
    connectNube();
    if (typeof syncDosimatProClient === "function") syncDosimatProClient();
    if (typeof syncEquipmentLocation === "function") syncEquipmentLocation(mac);
    switchTab(document.querySelector('nav [data-target="dashboard"]'), 'dashboard');
    showToast(`🔧 Conectado en Modo Técnico a: ${displayClient || mac}`);
}

const btnGuiaTecnico = document.getElementById('btnGuiaTecnico');
if (btnGuiaTecnico) {
    btnGuiaTecnico.onclick = () => {
        if (HELP_TOPICS["guia-tecnico"]) {
            customAlert(HELP_TOPICS["guia-tecnico"].text, HELP_TOPICS["guia-tecnico"].title);
        }
    };
}

const btnDisconnectTech = document.getElementById('btnDisconnectTech');
if (btnDisconnectTech) {
    btnDisconnectTech.onclick = () => {
        if (window.techValveOpen) {
            sendCommand({ comando: "SET_VALVE_MANUAL", estado: false });
            window.techValveOpen = false;
            const btnTV = document.getElementById('btnTechValve');
            if (btnTV) {
                btnTV.innerText = "ABRIR";
                btnTV.style.backgroundColor = "transparent";
                btnTV.style.color = "var(--text-main)";
            }
        }
        isTechRemoteActive = false;
        const headerTech = document.getElementById('headerTechMode');
        if (headerTech) headerTech.style.display = 'none';

        // 1. Desconectar MQTT del cliente
        if (mqttClient) {
            try { mqttClient.disconnect(); } catch (e) { }
            mqttClient = null;
        }

        // 2. Desuscribir Firestore listeners del cliente
        if (unsubscribeFirestore) { unsubscribeFirestore(); unsubscribeFirestore = null; }
        if (unsubscribeConfig) { unsubscribeConfig(); unsubscribeConfig = null; }
        if (unsubscribeProgramas) { unsubscribeProgramas(); unsubscribeProgramas = null; }
        if (unsubscribeLogs) { unsubscribeLogs(); unsubscribeLogs = null; }

        // 3. Limpiar MAC activa y modo de conexión
        currentMac = "";
        setConexionModo("OFFLINE");

        showToast("Conexión remota finalizada.");

        // 4. Volver a la pestaña de Técnicos
        const navTec = document.querySelector('nav [data-target="tecnicos"]');
        if (navTec) {
            switchTab(navTec, 'tecnicos');
        }
    };
}

const btnConnectRemote = document.getElementById('btnConnectRemote');
if (btnConnectRemote) {
    btnConnectRemote.onclick = () => {
        const inp = document.getElementById('inpRemoteMac');
        if (inp && inp.value.trim()) {
            connectRemoteDevice(inp.value.trim().toUpperCase());
        } else {
            customAlert("Ingresa la MAC del equipo.");
        }
    };
}

async function loadTecnicosUI() {
    const container = document.getElementById('listaTecnicos');
    if (!container) return;

    try {
        const snap = await getDocs(collection(db, "administradores"));
        container.innerHTML = '';
        if (snap.empty) {
            container.innerHTML = '<p style="color: var(--text-muted); font-size: 0.85rem;">No hay técnicos registrados.</p>';
            return;
        }
        snap.forEach(docSnap => {
            const data = docSnap.data();
            const email = docSnap.id;
            const nombre = data.nombre || 'Técnico';
            const clave = data.clave || '';

            const div = document.createElement('div');
            div.style.display = 'flex';
            div.style.alignItems = 'center';
            div.style.justifyContent = 'space-between';
            div.style.gap = '0.5rem';
            div.style.padding = '0.6rem 0.75rem';
            div.style.background = 'var(--bg-color)';
            div.style.borderRadius = '8px';
            div.style.border = '1px solid var(--card-border)';
            div.style.flexWrap = 'wrap';

            const safeNombre = String(nombre).replace(/"/g, '&quot;').replace(/'/g, "\\'");
            const safeEmail = String(email).replace(/"/g, '&quot;').replace(/'/g, "\\'");
            const safeClave = String(clave).replace(/"/g, '&quot;').replace(/'/g, "\\'");

            div.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: 3px; min-width: 180px; flex: 1;">
                    <div style="font-weight: 600; font-size: 0.95rem; color: var(--text-color);">${nombre}</div>
                    <div style="font-size: 0.82rem; color: var(--text-muted); display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                        <span>📧 ${email}</span>
                        ${clave ? `<span style="background: rgba(16,185,129,0.12); color: #10b981; padding: 1px 6px; border-radius: 4px; font-size: 0.75rem; font-weight: 500;">🔑 Clave: ${clave}</span>` : `<span style="background: rgba(245,158,11,0.12); color: #f59e0b; padding: 1px 6px; border-radius: 4px; font-size: 0.75rem; font-weight: 500;">⚠️ Sin clave guardada</span>`}
                    </div>
                </div>
                <div style="display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap;">
                    <button class="btn outline" style="width: auto; padding: 0.35rem 0.65rem; font-size: 0.8rem; display: flex; align-items: center; gap: 0.3rem; border-color: var(--accent); color: var(--accent);" onclick="copyRegisteredTecnicoData('${safeEmail}', '${safeNombre}', '${safeClave}')" title="Copiar datos para WhatsApp">
                        <span class="material-symbols-outlined" style="font-size: 1rem;">content_copy</span>
                        <span>Copiar para WhatsApp</span>
                    </button>
                    <button class="btn danger" style="width: auto; padding: 0.35rem 0.6rem; font-size: 0.8rem; background: var(--danger);" onclick="deleteTecnico('${safeEmail}')">Eliminar</button>
                </div>
            `;
            container.appendChild(div);
        });
    } catch (e) {
        console.error("Error cargando técnicos:", e);
    }
}

async function copyRegisteredTecnicoData(email, nombre, clave) {
    if (!email) return;
    
    let password = clave;
    if (!password) {
        const setClavePrompt = await customPrompt(
            `El técnico ${email} no tiene una clave registrada en Firestore.\n\nIngresá una clave (mín 6 car.) para guardarla y copiarla, o dejá vacío para copiar sólo los datos de acceso:`,
            "Asignar Clave a Técnico",
            "Contraseña"
        );
        if (setClavePrompt && setClavePrompt.trim().length >= 6) {
            password = setClavePrompt.trim();
            try {
                showToast("Guardando clave del técnico...");
                await setDoc(doc(db, "administradores", email), { clave: password }, { merge: true });
                
                // Intentar registrar en Firebase Auth si no existía
                const tempAppName = "tempTecnicoUpd_" + Date.now();
                let tempApp = null;
                try {
                    tempApp = initializeApp(firebaseConfig, tempAppName);
                    const tempAuth = getAuth(tempApp);
                    try {
                        const res = await createUserWithEmailAndPassword(tempAuth, email, password);
                        if (nombre) await updateProfile(res.user, { displayName: nombre });
                    } catch(aErr) {}
                    await signOut(tempAuth);
                } catch(e) {}
                finally {
                    if (tempApp) { try { await deleteApp(tempApp); } catch(e){} }
                }
                loadTecnicosUI();
            } catch(e) {
                console.warn("Error guardando clave:", e);
            }
        }
    }

    let texto = `🛠️ *Acceso Técnico - Dosimat IoT*\n\n`;
    if (nombre) texto += `👤 *Nombre:* ${nombre}\n`;
    texto += `📧 *Email:* ${email}\n`;
    if (password) texto += `🔑 *Contraseña:* ${password}\n`;
    texto += `\n🌐 *App Web:* https://dosimat-iot-v2.web.app\n\n_Ingresá con estas credenciales para acceder al Portal Técnico y configurar equipos._`;

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(texto);
        } else {
            const ta = document.createElement('textarea');
            ta.value = texto;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        showToast(`📋 Datos de ${nombre || email} copiados para WhatsApp`);
    } catch (err) {
        showToast("No se pudo copiar: " + err.message, true);
    }
}

window.copyRegisteredTecnicoData = copyRegisteredTecnicoData;

async function loadPinTecnicoAdmin() {
    const inp = document.getElementById('inpPinTecnicoAdmin');
    if (!inp) return;
    try {
        const segDoc = await getDoc(doc(db, "config_global", "seguridad"));
        if (segDoc.exists() && segDoc.data().pin_tecnico) {
            globalPinTecnico = String(segDoc.data().pin_tecnico);
            localStorage.setItem("dosimat_pin_tecnico", globalPinTecnico);
            inp.value = globalPinTecnico;
        } else {
            inp.value = globalPinTecnico || "2468";
        }
    } catch (e) {
        inp.value = globalPinTecnico || "2468";
    }
}

const btnGuardarPinTecnico = document.getElementById('btnGuardarPinTecnico');
if (btnGuardarPinTecnico) {
    btnGuardarPinTecnico.onclick = async () => {
        const inp = document.getElementById('inpPinTecnicoAdmin');
        if (!inp || !inp.value.trim()) {
            customAlert("Ingresa un PIN numérico válido.");
            return;
        }
        const newPin = inp.value.trim();
        if (newPin.length < 4 || newPin.length > 8) {
            customAlert("El PIN debe tener entre 4 y 8 dígitos.");
            return;
        }
        try {
            await setDoc(doc(db, "config_global", "seguridad"), {
                pin_tecnico: newPin,
                updated_at: Date.now()
            }, { merge: true });
            globalPinTecnico = newPin;
            localStorage.setItem("dosimat_pin_tecnico", newPin);
            showToast("🎉 PIN Maestro de Técnicos actualizado con éxito.");
        } catch (e) {
            showToast("Error guardando PIN: " + e.message, true);
        }
    };
}

const btnCopyTecnicoData = document.getElementById('btnCopyTecnicoData');
if (btnCopyTecnicoData) {
    btnCopyTecnicoData.onclick = async () => {
        const inpEmail = document.getElementById('inpNewTecnico');
        const inpNombre = document.getElementById('inpNewTecnicoNombre');
        const inpPass = document.getElementById('inpNewTecnicoPass');
        
        const email = inpEmail ? inpEmail.value.trim() : "";
        const nombre = inpNombre ? inpNombre.value.trim() : "";
        const password = inpPass ? inpPass.value.trim() : "";
        
        if (!email && !password) {
            customAlert("Ingresa al menos el email o contraseña para copiar los datos.", "Campos vacíos");
            return;
        }

        let texto = `🛠️ *Acceso Técnico - Dosimat IoT*\n\n`;
        if (nombre) texto += `👤 *Nombre:* ${nombre}\n`;
        if (email) texto += `📧 *Email:* ${email}\n`;
        if (password) texto += `🔑 *Contraseña:* ${password}\n`;
        texto += `\n🌐 *App Web:* https://dosimat-iot-v2.web.app\n\n_Ingresá con estas credenciales para acceder al Portal Técnico y configurar equipos._`;

        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(texto);
            } else {
                const ta = document.createElement('textarea');
                ta.value = texto;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            showToast("📋 Datos copiados al portapapeles para WhatsApp");
        } catch (err) {
            showToast("No se pudo copiar: " + err.message, true);
        }
    };
}

const btnAddTecnico = document.getElementById('btnAddTecnico');
if (btnAddTecnico) {
    btnAddTecnico.onclick = async () => {
        const inpEmail = document.getElementById('inpNewTecnico');
        const inpNombre = document.getElementById('inpNewTecnicoNombre');
        const inpPass = document.getElementById('inpNewTecnicoPass');
        
        if (!inpEmail || !inpEmail.value.trim()) {
            customAlert("Ingresa el email del técnico.");
            return;
        }
        const email = inpEmail.value.trim().toLowerCase();
        const nombre = inpNombre ? inpNombre.value.trim() : "";
        const password = inpPass ? inpPass.value.trim() : "";

        if (password && password.length < 6) {
            customAlert("La contraseña debe tener al menos 6 caracteres.", "Contraseña Corta");
            return;
        }

        try {
            showToast("Registrando técnico y permisos...");
            
            // 1. Guardar rol y clave en Firestore administradores
            const docPayload = { nombre: nombre, rol: "tecnico", ts: Date.now() };
            if (password) docPayload.clave = password;
            await setDoc(doc(db, "administradores", email), docPayload, { merge: true });

            // 2. Si se especificó contraseña, crear o actualizar la cuenta en Firebase Auth sin desloguear al admin
            let authMsg = "";
            if (password) {
                const tempAppName = "tempTecnicoAuth_" + Date.now();
                let tempApp = null;
                try {
                    tempApp = initializeApp(firebaseConfig, tempAppName);
                    const tempAuth = getAuth(tempApp);
                    const res = await createUserWithEmailAndPassword(tempAuth, email, password);
                    if (nombre) {
                        await updateProfile(res.user, { displayName: nombre });
                    }
                    await signOut(tempAuth);
                    authMsg = " Cuenta de acceso creada con éxito.";
                } catch (authErr) {
                    if (authErr.code === 'auth/email-already-in-use') {
                        authMsg = " (El correo ya existía en Auth, se le asignaron permisos de técnico).";
                    } else {
                        console.warn("Aviso al crear en Auth:", authErr);
                        authMsg = ` (Aviso Auth: ${authErr.message})`;
                    }
                } finally {
                    if (tempApp) {
                        try { await deleteApp(tempApp); } catch(e) {}
                    }
                }

                // Autocopiar datos para WhatsApp
                let textoWsp = `🛠️ *Acceso Técnico - Dosimat IoT*\n\n`;
                if (nombre) textoWsp += `👤 *Nombre:* ${nombre}\n`;
                textoWsp += `📧 *Email:* ${email}\n`;
                textoWsp += `🔑 *Contraseña:* ${password}\n`;
                textoWsp += `\n🌐 *App Web:* https://dosimat-iot-v2.web.app\n\n_Ingresá con estas credenciales para acceder al Portal Técnico y configurar equipos._`;
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(textoWsp);
                    }
                } catch(e) {}
            }

            customAlert(
                `Técnico ${email} guardado con éxito.${authMsg}\n\n` + (password ? `📋 Los datos de acceso fueron copiados al portapapeles para que puedas pegarlos en WhatsApp.` : `Puede ingresar a la App con ese correo.`),
                "Técnico Registrado"
            );
            
            inpEmail.value = "";
            if (inpNombre) inpNombre.value = "";
            if (inpPass) inpPass.value = "";
            loadTecnicosUI();
        } catch (e) {
            showToast("Error agregando técnico: " + e.message, true);
        }
    };
}

async function deleteTecnico(email) {
    if (!email) return;
    const cleanEmail = email.toLowerCase().trim();
    const emailKey = cleanEmail.replace(/\./g, '_');

    if (await customConfirm(`¿Eliminar definitivamente al técnico ${cleanEmail}?\n\nEsta acción borrará sus permisos, dará de baja su cuenta y removerá su acceso en todas las bases.`, "Eliminar Técnico")) {
        showToast(`Eliminando cuenta y accesos de ${cleanEmail}...`);
        try {
            // 1. Obtener datos antes de borrar (para ver si tiene clave guardada y eliminar de Firebase Auth)
            let savedClave = "";
            try {
                const admSnap = await getDoc(doc(db, "administradores", cleanEmail));
                if (admSnap.exists() && admSnap.data().clave) {
                    savedClave = admSnap.data().clave;
                }
            } catch(e) {}

            // 2. Intentar eliminar usuario de Firebase Auth
            if (savedClave) {
                const tempAppName = "tempDelAuth_" + Date.now();
                let tempApp = null;
                try {
                    tempApp = initializeApp(firebaseConfig, tempAppName);
                    const tempAuth = getAuth(tempApp);
                    const uCred = await signInWithEmailAndPassword(tempAuth, cleanEmail, savedClave);
                    if (uCred.user) {
                        await deleteUser(uCred.user);
                    }
                } catch(authErr) {
                    console.warn("Aviso eliminando cuenta en Auth:", authErr);
                } finally {
                    if (tempApp) {
                        try { await deleteApp(tempApp); } catch(e) {}
                    }
                }
            }

            // 3. Borrar de colección administradores
            try {
                await deleteDoc(doc(db, "administradores", cleanEmail));
            } catch(e) {}

            // 4. Borrar de colección usuarios y sus subcolecciones si existía
            try {
                const uSnap = await getDocs(collection(db, "usuarios"));
                for (const uDoc of uSnap.docs) {
                    const uData = uDoc.data();
                    const uEmail = (uData.email || "").toLowerCase().trim();
                    if (uEmail === cleanEmail || uDoc.id === cleanEmail) {
                        try {
                            const asigSnap = await getDocs(collection(db, "usuarios", uDoc.id, "equipos_asignados"));
                            for (const asigDoc of asigSnap.docs) {
                                await deleteDoc(asigDoc.ref);
                            }
                        } catch(e) {}
                        await deleteDoc(uDoc.ref);
                    }
                }
            } catch(e) {
                console.warn("Aviso limpiando en usuarios:", e);
            }

            // 5. Borrar de accesos_compartidos globales
            try {
                const acSnap = await getDocs(collection(db, "accesos_compartidos"));
                for (const acDoc of acSnap.docs) {
                    const acData = acDoc.data();
                    const acEmail = (acData.email || "").toLowerCase().trim();
                    if (acEmail === cleanEmail || acDoc.id.startsWith(`${emailKey}_`) || acDoc.id.startsWith(`${cleanEmail}_`)) {
                        await deleteDoc(acDoc.ref);
                    }
                }
            } catch(e) {}

            // 6. Borrar referencias de cuentas_compartidas dentro de cada equipo
            try {
                const eqSnap = await getDocs(collection(db, "equipos"));
                for (const eqDoc of eqSnap.docs) {
                    try {
                        await deleteDoc(doc(db, "equipos", eqDoc.id, "cuentas_compartidas", emailKey));
                    } catch(e) {}
                }
            } catch(e) {}

            showToast("Técnico eliminado y dado de baja de todas las bases.");
            loadTecnicosUI();
        } catch (e) {
            console.error("Error al eliminar técnico:", e);
            showToast("Error al eliminar técnico: " + e.message, true);
        }
    }
}

async function deleteRemoteDevice(mac) {
    if (!mac) return;
    
    // 1ra Confirmación
    const confirmed = await customConfirm(
        `¿Deseas dar de baja el equipo ${mac}?\n\nEsto eliminará el equipo de la base de datos, desvinculará a sus propietarios y borrará su configuración e historial.`,
        "Baja de Equipo"
    );
    if (!confirmed) return;

    // 2da Confirmación (Escribir "Eliminar")
    const promptValue = await customPrompt(
        `Esta acción es irreversible.\nPara confirmar la baja definitiva del equipo ${mac}, escribí la palabra "Eliminar":`,
        "Confirmación de Seguridad",
        "Escribí Eliminar"
    );

    if (promptValue === null) {
        return;
    }

    if (String(promptValue).trim().toLowerCase() !== "eliminar") {
        showToast("Baja cancelada: la palabra ingresada no coincide.", true);
        return;
    }

    showToast(`Dando de baja el equipo ${mac}...`);

    try {
        // 1. Intentar enviar comando de factory reset por MQTT si estamos conectados
        try {
            if (mqttClient && mqttClient.isConnected()) {
                const msg = new Paho.MQTT.Message(JSON.stringify({ comando: "FACTORY_RESET" }));
                msg.destinationName = `dosimat/${mac}/cmd`;
                mqttClient.send(msg);
            }
        } catch (mqttErr) {
            console.warn("Aviso MQTT al dar de baja:", mqttErr);
        }

        // 2. Eliminar referencias en todos los usuarios registrados
        try {
            const userSnap = await getDocs(collection(db, "usuarios"));
            for (const userDoc of userSnap.docs) {
                try {
                    const eqRef = doc(db, "usuarios", userDoc.id, "equipos_asignados", mac);
                    await deleteDoc(eqRef);
                } catch(e) {}

                try {
                    const udata = userDoc.data();
                    let needsUpdate = false;
                    let updatePayload = {};
                    if (udata.equipos && Array.isArray(udata.equipos) && udata.equipos.includes(mac)) {
                        updatePayload.equipos = udata.equipos.filter(e => e !== mac);
                        needsUpdate = true;
                    }
                    if (udata.id_equipo === mac) {
                        updatePayload.id_equipo = (updatePayload.equipos && updatePayload.equipos.length > 0) ? updatePayload.equipos[0] : "";
                        needsUpdate = true;
                    }
                    if (needsUpdate) {
                        await updateDoc(doc(db, "usuarios", userDoc.id), updatePayload);
                    }
                } catch(e) {}
            }
        } catch(userErr) {
            console.warn("Aviso eliminando referencias en usuarios:", userErr);
        }

        // 3. Eliminar accesos compartidos globales vinculados a este equipo
        try {
            const acSnap = await getDocs(collection(db, "accesos_compartidos"));
            for (const acDoc of acSnap.docs) {
                const acData = acDoc.data();
                if (acDoc.id.endsWith(`_${mac}`) || acDoc.id.includes(mac) || acData.mac === mac || acData.id_equipo === mac) {
                    await deleteDoc(acDoc.ref);
                }
            }
        } catch(e) {
            console.warn("Aviso eliminando accesos_compartidos:", e);
        }

        // 4. Eliminar todas las subcolecciones conocidas y documento raíz en /equipos/${mac}
        try { await deleteDoc(doc(db, "equipos", mac, "estado", "actual")); } catch(e) {}
        try { await deleteDoc(doc(db, "equipos", mac, "config", "actual")); } catch(e) {}
        try { await deleteDoc(doc(db, "equipos", mac, "programas", "actual")); } catch(e) {}

        try {
            const logsSnap = await getDocs(collection(db, "equipos", mac, "logs"));
            for (const d of logsSnap.docs) { await deleteDoc(d.ref); }
        } catch(e) {}

        try {
            const hdSnap = await getDocs(collection(db, "equipos", mac, "historial_dosis"));
            for (const d of hdSnap.docs) { await deleteDoc(d.ref); }
        } catch(e) {}

        try {
            const propSnap = await getDocs(collection(db, "equipos", mac, "propietarios"));
            for (const d of propSnap.docs) { await deleteDoc(d.ref); }
        } catch(e) {}

        try {
            const ccSnap = await getDocs(collection(db, "equipos", mac, "cuentas_compartidas"));
            for (const d of ccSnap.docs) { await deleteDoc(d.ref); }
        } catch(e) {}

        try {
            const cmdSnap = await getDocs(collection(db, "equipos", mac, "comandos"));
            for (const d of cmdSnap.docs) { await deleteDoc(d.ref); }
        } catch(e) {}

        try { await deleteDoc(doc(db, "equipos", mac)); } catch(e) {}

        // 5. Limpieza de claves en LocalStorage asociadas al equipo
        try {
            localStorage.removeItem("dosimat_pro_client_id_" + mac);
            localStorage.removeItem("dosimat_pro_email_" + mac);
            localStorage.removeItem("dosimat_ignorar_banner_repo_" + mac);
            localStorage.removeItem("dosimat_nombre_" + mac);
            localStorage.removeItem("dosimat_litros_" + mac);
            localStorage.removeItem("dosimat_pileta_vol_" + mac);
            localStorage.removeItem("dosimat_wifi_cred_" + mac);
            localStorage.removeItem("dosimat_sync_time_" + mac);
        } catch(e) {}

        // 6. Si el equipo dado de baja era el activo actualmente, desconectar y limpiar sesión
        if (currentMac === mac) {
            currentMac = "";
            localStorage.removeItem("dosimat_mac");
            isTechRemoteActive = false;
            const headerTech = document.getElementById('headerTechMode');
            if (headerTech) headerTech.style.display = 'none';
            setConexionModo("OFFLINE");
            const lbl = document.getElementById('lblMac');
            if (lbl) lbl.innerText = "--:--:--:--:--:--";
        }

        showToast(`Equipo ${mac} dado de baja exitosamente.`);
        await loadAdminGlobal();
    } catch (e) {
        console.error("Error al dar de baja:", e);
        showToast("Error al dar de baja: " + e.message, true);
    }
}

window.connectRemoteDevice = connectRemoteDevice;
window.deleteRemoteDevice = deleteRemoteDevice;
window.deleteTecnico = deleteTecnico;

console.log("Dosimat PWA v2 (Con LED virtual, timestamps seguros y refuerzo instantáneo) inicializada.");

// ==========================================
// RESTAURACIÓN LOGICA BLE Y VINCULACIÓN
// ==========================================

const SERVICE_UUID = "6E400001-B5A3-F393-E0A9-E50E24DCCA9E".toLowerCase();
const RX_UUID = "6E400002-B5A3-F393-E0A9-E50E24DCCA9E".toLowerCase();
const TX_UUID = "6E400003-B5A3-F393-E0A9-E50E24DCCA9E".toLowerCase();

let bleDevice = null;
let bleServer = null;
let rxCharacteristic = null;
let txCharacteristic = null;
let rxBuffer = "";
let bleTxQueue = [];
let isBleTxActive = false;
let logsSyncTriggered = false;
let bleLogsTemp = [];

async function onDisconnected() {
    console.log("Servidor GATT BLE desconectado.");
    if (window.blePollInterval) {
        clearInterval(window.blePollInterval);
        window.blePollInterval = null;
    }
    rxCharacteristic = null;
    txCharacteristic = null;
    logsSyncTriggered = false;
    lastTelemetryReceivedTs = 0;
    
    setConexionModo("OFFLINE", "", "Bluetooth Desconectado");
    if (currentMac) {
        connectNube();
    }
}

async function vincularEquipo(chipId) {
    if (!currentUser) return false;
    
    // Si el usuario es Técnico o Administrador, solo ingresa en modo soporte/instalación sin registrarse como propietario
    const isTech = (typeof userEsTecnicoOAdmin !== 'undefined' && userEsTecnicoOAdmin) || 
                   (localStorage.getItem("dosimat_user_role") === "tecnico" || localStorage.getItem("dosimat_user_role") === "super_admin");
    
    if (isTech) {
        showToast("Acceso Técnico: Conectado sin alterar la titularidad del equipo.");
        return true;
    }

    // Verificación de seguridad para usuarios clientes: ¿Está asignado a otra persona?
    try {
        const userCleanEmail = (currentUser.email || "").toLowerCase().trim();

        // 1. Comprobar si el equipo fue preasignado o tiene como owner_email este mismo correo
        let isDesignatedOwner = false;
        try {
            const eqSnap = await getDoc(doc(db, "equipos", chipId));
            if (eqSnap.exists() && eqSnap.data()) {
                const eqOwnerEmail = (eqSnap.data().owner_email || "").toLowerCase().trim();
                if (eqOwnerEmail && eqOwnerEmail === userCleanEmail) {
                    isDesignatedOwner = true;
                }
            }
        } catch (eOwnerCheck) {
            console.warn("Aviso verificando owner_email en vincularEquipo:", eOwnerCheck);
        }

        const q = query(collection(db, "usuarios"), where("equipos", "array-contains", chipId));
        const snaps = await getDocs(q);
        let alreadyOwnedByClient = false;
        let ownerEmails = [];

        for (const s of snaps.docs) {
            if (s.id !== currentUser.uid) {
                const udata = s.data();
                const uEmail = (udata.email || "").toLowerCase().trim();
                
                // Si el dueño registrado tiene el MISMO email del usuario actual (re-registro del usuario, cambio de UID o cuenta previa)
                const isSameEmail = Boolean(uEmail && userCleanEmail && uEmail === userCleanEmail);

                // Si el dueño anterior registrado era una cuenta técnica/admin, limpiar la referencia para transferir al cliente real
                const isPreviousOwnerTech = (uEmail === "gab.aldazabal@gmail.com" || uEmail === "gab.aldazabal@gmail.com.ar");
                let isTechAdminDoc = false;
                if (!isPreviousOwnerTech && uEmail) {
                    try {
                        const tecDoc = await getDoc(doc(db, "administradores", uEmail));
                        if (tecDoc.exists() && (tecDoc.data().rol === "tecnico" || tecDoc.data().rol === "admin")) {
                            isTechAdminDoc = true;
                        }
                    } catch (eT) {}
                }

                // Si es el mismo correo, o si el usuario actual es el titular designado por el técnico, o si el dueño anterior era técnico:
                if (isSameEmail || isDesignatedOwner || isPreviousOwnerTech || isTechAdminDoc) {
                    try {
                        const techEq = (udata.equipos || []).filter(e => e !== chipId);
                        await setDoc(doc(db, "usuarios", s.id), { 
                            equipos: techEq,
                            id_equipo: (udata.id_equipo === chipId ? (techEq[0] || null) : udata.id_equipo)
                        }, { merge: true });
                        await deleteDoc(doc(db, "usuarios", s.id, "equipos_asignados", chipId)).catch(() => {});
                        await deleteDoc(doc(db, "equipos", chipId, "propietarios", s.id)).catch(() => {});
                    } catch (eClean) {}
                } else {
                    alreadyOwnedByClient = true;
                    if (uEmail) ownerEmails.push(uEmail);
                }
            }
        }

        // Limpiar propietarios residuales en la subcolección del equipo si el usuario es el titular legítimo
        if (isDesignatedOwner) {
            try {
                const propSnap = await getDocs(collection(db, "equipos", chipId, "propietarios"));
                for (const pDoc of propSnap.docs) {
                    if (pDoc.id !== currentUser.uid) {
                        await deleteDoc(pDoc.ref).catch(() => {});
                    }
                }
            } catch (eP) {}
        }
        
        if (alreadyOwnedByClient && !isDesignatedOwner) {
            customAlert("Este equipo ya se encuentra registrado por otro usuario" + (ownerEmails.length ? " (" + ownerEmails.join(", ") + ")" : "") + ". Si consideras que es un error, solicita un reseteo de fábrica al soporte técnico.");
            return false;
        }
        
        // Proceder con la vinculación para el cliente real
        const refProp = doc(db, "equipos", chipId, "propietarios", currentUser.uid);
        await setDoc(refProp, { activo: true, email: userCleanEmail }, { merge: true });
        
        const refAsign = doc(db, "usuarios", currentUser.uid, "equipos_asignados", chipId);
        await setDoc(refAsign, { activo: true }, { merge: true });
        
        const refUser = doc(db, "usuarios", currentUser.uid);
        const userDoc = await getDoc(refUser);
        let eqList = [];
        if (userDoc.exists() && userDoc.data().equipos) eqList = userDoc.data().equipos;
        if (!eqList.includes(chipId)) eqList.push(chipId);
        await setDoc(refUser, { id_equipo: chipId, equipos: eqList, email: userCleanEmail }, { merge: true });

        if (currentUser.email) {
            await setDoc(doc(db, "equipos", chipId), { owner_email: userCleanEmail }, { merge: true });
        }

        const activeMode = localStorage.getItem("dosimat_connectivity_mode") || "WIFI_CLOUD";
        localStorage.setItem(`dosimat_connectivity_mode_${chipId}`, activeMode);
        await setDoc(doc(db, "equipos", chipId), { connectivity_mode: activeMode }, { merge: true }).catch(() => {});
        
        return true;
    } catch(e) {
        console.error("Error validando/vinculando:", e);
        return false;
    }
}

let bleDecoder = new TextDecoder('utf-8');
let bleDiagLog = [];
function addBleDiag(msg) {
    bleDiagLog.push(`${new Date().toLocaleTimeString('es-AR', { hour12: false })} ${msg}`);
    if (bleDiagLog.length > 10) bleDiagLog.shift();
}

async function handleNotifications(event) {
    const value = event?.target?.value;
    if (!value) return;
    const bytes = (value instanceof DataView)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : value;
    const chunk = bleDecoder.decode(bytes, { stream: true });
    if (!window._bleRxLoggedOnce) {
        window._bleRxLoggedOnce = true;
        console.log("[BLE_RX] Primer chunk recibido:", chunk);
        addBleDiag(`RX1: ${chunk.slice(0, 30)}`);
    }
    
    rxBuffer += chunk;
    
    let boundary = rxBuffer.indexOf('\n');
    while (boundary !== -1) {
        const line = rxBuffer.substring(0, boundary).trim();
        rxBuffer = rxBuffer.substring(boundary + 1);
        
        if (line) {
            try {
                const data = JSON.parse(line);
                
                // 1. Sincronización automática de Logs Offline
                if (data.tipo === "LOG_ENTRY" && data.data) {
                    bleLogsTemp.push(data.data);
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }
                
                if (data.tipo === "LOGS_END") {
                    showToast("Historial descargado por BLE.");
                    logsSyncTriggered = false; // Resetear para permitir nueva descarga
                    
                    // Procesar registros históricos si los hay
                    if (bleLogsTemp.length > 0 && currentMac) {
                        if (currentUser) {
                            try {
                                const logsCol = collection(db, "equipos", currentMac, "logs");
                                for (const logItem of bleLogsTemp) {
                                    const logId = `log_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
                                    await setDoc(doc(logsCol, logId), {
                                        fecha: logItem.fecha || new Date(logItem.ts * 1000).toLocaleString(),
                                        segundos: parseFloat(logItem.segundos || logItem.duracion || 0),
                                        tipo: logItem.tipo || "evento",
                                        refuerzo: !!logItem.refuerzo,
                                        timestamp: logItem.ts * 1000
                                    });
                                }
                                showToast(`Sincronizados ${bleLogsTemp.length} logs locales`);
                            } catch (err) {
                                console.error("Fallo al subir logs BLE:", err);
                            }
                        } else {
                            // Mostrar logs locales si no hay Firestore
                            const tbody = document.querySelector('#tablaHistorial tbody');
                            if (tbody) {
                                let html = "";
                                for (const lg of bleLogsTemp) {
                                    html += `<tr>
                                        <td>${lg.fecha || new Date(lg.ts * 1000).toLocaleString()}</td>
                                        <td>${lg.tipo || "evento"}</td>
                                    </tr>`;
                                }
                                tbody.innerHTML = html;
                            }
                        }
                    }
                    bleLogsTemp = [];
                    await sendCommand({comando: "CLEAR_LOGS"}, true);
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }
                
                if (data.tipo === "ACK_CLEAR_LOGS") {
                    showToast("Historial local de logs limpiado en placa.");
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                if (data.tipo === "CONFIG") {
                    if (typeof updateConfigUI === "function") updateConfigUI(data.data);
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                if (data.tipo === "LOGS_LIST" && data.logs) {
                    if (typeof renderLogsList === "function") renderLogsList(data.logs);
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                if (data.tipo === "PROGRAMAS") {
                    if (typeof updateProgramasUI === "function") updateProgramasUI(data.data || data);
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                if (data.tipo === "ACK_CRON") {
                    if (pendingCronogramaTimeoutId) {
                        clearTimeout(pendingCronogramaTimeoutId);
                        pendingCronogramaTimeoutId = null;
                        setCronogramaInputsDisabled(false);
                        showToast("✅ Cronograma guardado y confirmado por el dosificador.");
                    }
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                if (data.tipo === "ACK_CONFIG" || data.tipo === "ACK_CFG") {
                    showToast("✅ Parámetros confirmados por el dosificador.");
                    boundary = rxBuffer.indexOf('\n');
                    continue;
                }

                // 2. Parser de telemetría compacta
                const innerData = data.tipo === "TELEMETRIA" ? data.data : data;
                const chipId = innerData.id_equipo || data.id_equipo;

                // 3. Vinculación y registro automático libre
                if (chipId) {
                    const oldMac = currentMac;
                    
                    if (oldMac !== chipId) {
                        if (currentUser) {
                            const canLink = await vincularEquipo(chipId);
                            addBleDiag(`vincular(${chipId}): ${canLink}`);
                            if (!canLink) {
                                console.warn("Desconectando BLE por fallo de vinculación", { chipId, canLink });
                                if (bleDevice && bleDevice.gatt.connected) bleDevice.gatt.disconnect();
                                return; // Rechazado por seguridad
                            }
                            connectNube();
                        }
                        currentMac = chipId;
                        const lbl = document.getElementById('lblMac');
                        if (lbl) lbl.innerText = currentMac;
                        if (typeof syncDosimatProClient === "function") {
                            syncDosimatProClient();
                        }
                        if (typeof syncEquipmentLocation === "function") {
                            syncEquipmentLocation(chipId);
                        }
                    }

                    // Solicitar descarga de logs offline una sola vez
                    if (!logsSyncTriggered) {
                        logsSyncTriggered = true;
                        bleLogsTemp = [];
                        setTimeout(() => {
                            sendCommand({comando: "GET_LOGS"}, true);
                            sendCommand({comando: "GET_CONFIG"}, true);
                            sendCommand({comando: "GET_PROGRAMAS"}, true);
                        }, 1500);
                    }
                }
                
                lastTelemetryReceivedTs = Date.now();
                window._bleTelemetryReceivedThisSession = true;
                if (modoConexion !== "BLE") {
                    setConexionModo("BLE");
                }
                if (typeof updateUI === "function") updateUI(data);

            } catch (e) {
                console.error("Fallo decodificación BLE:", e);
            }
        }
        boundary = rxBuffer.indexOf('\n');
    }
}

async function _processBleQueue() {
    if (bleTxQueue.length === 0) {
        isBleTxActive = false;
        return;
    }
    isBleTxActive = true;
    const obj = bleTxQueue.shift();
    const rawStr = JSON.stringify(obj) + "\n";
    const encoder = new TextEncoder();
    const rawBytes = encoder.encode(rawStr);
    
    try {
        const chunkSize = 20;
        for (let i = 0; i < rawBytes.length; i += chunkSize) {
            // Usar .slice() en lugar de .subarray() para crear un ArrayBuffer propio (byteOffset=0);
            // Bluefy en iOS ignora byteOffset en vistas subarray y reenvía siempre los primeros 20 bytes.
            const subArray = rawBytes.slice(i, i + chunkSize);
            if (typeof rxCharacteristic.writeValueWithoutResponse === "function") {
                try {
                    await rxCharacteristic.writeValueWithoutResponse(subArray);
                } catch (errNoResp) {
                    if (typeof rxCharacteristic.writeValueWithResponse === "function") {
                        await rxCharacteristic.writeValueWithResponse(subArray);
                    } else if (typeof rxCharacteristic.writeValue === "function") {
                        await rxCharacteristic.writeValue(subArray);
                    } else {
                        throw errNoResp;
                    }
                }
            } else if (typeof rxCharacteristic.writeValueWithResponse === "function") {
                await rxCharacteristic.writeValueWithResponse(subArray);
            } else if (typeof rxCharacteristic.writeValue === "function") {
                await rxCharacteristic.writeValue(subArray);
            }
            await new Promise(r => setTimeout(r, 45));
        }
        console.log("Comando enviado por BLE:", obj.comando);
        addBleDiag(`TX OK: ${obj.comando}`);
    } catch (e) {
        console.error("Fallo envío BLE:", e);
        const errTx = (e && e.message) ? e.message : String(e || "err");
        addBleDiag(`TX ERR (${obj.comando}): ${errTx}`);
        showToast("No se pudo enviar orden por Bluetooth", true);
    }
    setTimeout(_processBleQueue, 100);
}

function syncRtcBLE() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    sendCommand({
        comando: "sync_rtc",
        fecha: `${y}-${m}-${d}`,
        hora: `${h}:${min}`
    }, true);
}

function initBleUiControls() {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const hasWebBluetooth = !!navigator.bluetooth;

    // Selector de Dispositivo en Tarjeta de Ajustes
    const btnTabAndroid = document.getElementById('btnTabBleAndroid');
    const btnTabIos = document.getElementById('btnTabBleIos');
    const viewAndroid = document.getElementById('viewBleAndroid');
    const viewIos = document.getElementById('viewBleIos');

    const setTab = (target) => {
        if (target === "ios") {
            if (viewIos) viewIos.style.display = "block";
            if (viewAndroid) viewAndroid.style.display = "none";
            if (btnTabIos) {
                btnTabIos.style.background = "var(--accent)";
                btnTabIos.style.color = "#ffffff";
            }
            if (btnTabAndroid) {
                btnTabAndroid.style.background = "transparent";
                btnTabAndroid.style.color = "var(--text-muted)";
            }
        } else {
            if (viewAndroid) viewAndroid.style.display = "block";
            if (viewIos) viewIos.style.display = "none";
            if (btnTabAndroid) {
                btnTabAndroid.style.background = "var(--accent)";
                btnTabAndroid.style.color = "#ffffff";
            }
            if (btnTabIos) {
                btnTabIos.style.background = "transparent";
                btnTabIos.style.color = "var(--text-muted)";
            }
        }
    };

    if (btnTabAndroid) btnTabAndroid.onclick = () => setTab("android");
    if (btnTabIos) btnTabIos.onclick = () => setTab("ios");

    // Por defecto, si es iOS y NO está en Bluefy, activar pestaña de iPhone
    if (isIos && !hasWebBluetooth) {
        setTab("ios");
    } else {
        setTab("android");
    }

    // Botones de copiar URL de la app
    const copyAppUrl = async () => {
        const appUrl = "https://dosimat-iot-v2.web.app";
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(appUrl);
            } else {
                const tempInput = document.createElement("input");
                tempInput.value = appUrl;
                document.body.appendChild(tempInput);
                tempInput.select();
                document.execCommand("copy");
                document.body.removeChild(tempInput);
            }
            showToast("📋 ¡Enlace copiado! Abrí Bluefy y pegalo en la barra de direcciones.");
        } catch(e) {
            showToast(`Enlace: ${appUrl}`);
        }
    };

    const btnCopySettings = document.getElementById('btnCopiarUrlDosimat');
    if (btnCopySettings) btnCopySettings.onclick = copyAppUrl;

    const btnCopyModal = document.getElementById('btnCopiarUrlModalBle');
    if (btnCopyModal) btnCopyModal.onclick = copyAppUrl;
}

function openConnectBleModal() {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const hasWebBluetooth = !!navigator.bluetooth;

    const auth = document.getElementById("authOverlay");
    if (auth) auth.style.display = "none";
    const connect = document.getElementById("connectOverlay");
    if (connect) connect.style.display = "flex";

    const boxNormal = document.getElementById("boxBleNormalContent");
    const boxIos = document.getElementById("boxBleIosGuideContent");
    const connectStatus = document.getElementById("connectStatus");

    if (isIos && !hasWebBluetooth) {
        if (boxNormal) boxNormal.style.display = "none";
        if (boxIos) boxIos.style.display = "block";
        if (connectStatus) connectStatus.innerText = "Se requiere el navegador Bluefy para Bluetooth en iPhone / iPad.";
    } else {
        if (boxNormal) boxNormal.style.display = "block";
        if (boxIos) boxIos.style.display = "none";
        if (connectStatus) connectStatus.innerText = "Conéctate directamente al dosificador para configurarlo.";
    }
}

// BINDINGS DE LOS BOTONES
document.addEventListener('DOMContentLoaded', () => {
    initBleUiControls();

    const btnConnectBLE = document.getElementById('btnConnectBLE');
    if (btnConnectBLE) {
        btnConnectBLE.onclick = async () => {
            if (!navigator.bluetooth) {
                openConnectBleModal();
                return;
            }
            const status = document.getElementById('connectStatus');
            if (status) status.innerText = "Escaneando dispositivos DOSIMAT...";
            let bleStep = "escaneo";
            try {
                // Limpiar cualquier sesión GATT previa colgada (crítico en iOS / Bluefy)
                if (typeof bleDevice !== "undefined" && bleDevice) {
                    try { bleDevice.removeEventListener('gattserverdisconnected', onDisconnected); } catch (_) {}
                    if (bleDevice.gatt && bleDevice.gatt.connected) {
                        try { bleDevice.gatt.disconnect(); } catch (_) {}
                        await new Promise(r => setTimeout(r, 250));
                    }
                }
                rxBuffer = "";
                bleTxQueue = [];
                isBleTxActive = false;
                logsSyncTriggered = false;
                window._bleRxLoggedOnce = false;
                window._bleTelemetryReceivedThisSession = false;
                bleDiagLog = [];

                bleStep = "requestDevice";
                bleDevice = await navigator.bluetooth.requestDevice({
                    filters: [{ namePrefix: "Dosimat" }, { services: [SERVICE_UUID] }],
                    optionalServices: [SERVICE_UUID]
                });

                bleDevice.addEventListener('gattserverdisconnected', onDisconnected);
                bleStep = "gatt.connect";
                if (status) status.innerText = "Conectando al servidor GATT...";
                bleServer = await bleDevice.gatt.connect();

                bleStep = "getPrimaryService";
                if (status) status.innerText = "Buscando UART Service...";
                const service = await bleServer.getPrimaryService(SERVICE_UUID);

                bleStep = "getCharacteristic";
                if (status) status.innerText = "Configurando características...";
                rxCharacteristic = await service.getCharacteristic(RX_UUID);
                txCharacteristic = await service.getCharacteristic(TX_UUID);

                bleStep = "startNotifications";
                // En iOS / Bluefy conviene registrar el listener ANTES de startNotifications
                txCharacteristic.removeEventListener('characteristicvaluechanged', handleNotifications);
                txCharacteristic.addEventListener('characteristicvaluechanged', handleNotifications);
                await txCharacteristic.startNotifications();
                await new Promise(r => setTimeout(r, 250));

                if (status) status.innerText = "¡Conexión BLE establecida!";
                addBleDiag("GATT + Notify OK");
                setConexionModo("BLE");
                setTimeout(() => {
                    const overlay = document.getElementById('connectOverlay');
                    if (overlay) overlay.style.display = 'none';
                }, 800);

                // Esperar a que Apple CoreBluetooth estabilice la negociación GATT antes de escribir
                setTimeout(() => {
                    if (bleDevice && bleDevice.gatt && bleDevice.gatt.connected) {
                        syncRtcBLE();
                    }
                }, 2000);

                // Si tras 6s no llegó telemetría en iOS, mostrar diagnóstico en pantalla
                if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream) {
                    setTimeout(() => {
                        if (!window._bleTelemetryReceivedThisSession && typeof customAlert === "function") {
                            customAlert("Diagnóstico BLE iPhone:\n" + (bleDiagLog.join("\n") || "Sin eventos"), "Sin respuesta BLE");
                        }
                    }, 6000);
                }

            } catch (e) {
                const errMsg = (e && e.message) ? e.message : (typeof e === "string" ? e : JSON.stringify(e || "Error desconocido"));
                if (status) status.innerText = `Error BLE [${bleStep}]: ${errMsg}`;
                console.error(`Error BLE [${bleStep}]:`, e);
            }
        };
    }

    const btnCancelBLE = document.getElementById('btnCancelBLE');
    if (btnCancelBLE) {
        btnCancelBLE.onclick = () => {
            const overlay = document.getElementById('connectOverlay');
            if (overlay) overlay.style.display = 'none';
        };
    }

    const btnConnectManual = document.getElementById('btnConnectManual');
    if (btnConnectManual) {
        btnConnectManual.onclick = async () => {
            const txtManualMac = document.getElementById('txtManualMac');
            if (!txtManualMac) return;
            const mac = txtManualMac.value.trim().toUpperCase();
            if (!mac) {
                customAlert("Ingresa un ID válido.");
                return;
            }
            const canLink = await vincularEquipo(mac);
            if (canLink) {
                currentMac = mac;
                document.getElementById('lblMac').innerText = currentMac;
                connectNube();
                const overlay = document.getElementById('connectOverlay');
                if (overlay) overlay.style.display = 'none';
                showToast("Equipo vinculado exitosamente.");
            }
        };
    }
});

const btnShowConnectBLE = document.getElementById('btnShowConnectBLE');
if (btnShowConnectBLE) {
    btnShowConnectBLE.onclick = () => {
        openConnectBleModal();
    };
}

// Delegación de click para botón de conexión BLE en el Panel principal
document.addEventListener('click', (e) => {
    const btn = e.target.closest('#btnConnectBleFromPanel');
    if (btn) {
        if (typeof openConnectBleModal === "function") {
            openConnectBleModal();
            const btnConnectBLE = document.getElementById('btnConnectBLE');
            if (btnConnectBLE && navigator.bluetooth) {
                btnConnectBLE.click();
            }
        } else {
            const btnBLE = document.getElementById('btnShowConnectBLE');
            if (btnBLE) btnBLE.click();
        }
    }
});


// ==========================================
// PWA INSTALL LOGIC
// ==========================================
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true || document.referrer.includes('android-app://');
    if (!isStandalone && !localStorage.getItem('pwa_dismissed_v2')) {
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.style.display = 'flex';
    }
});

window.addEventListener('DOMContentLoaded', () => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true || document.referrer.includes('android-app://');
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    if (isIos && !isStandalone && !localStorage.getItem('pwa_dismissed_v2')) {
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.style.display = 'flex';
    }

    const btnAcceptInstall = document.getElementById('btnAcceptInstall');
    if (btnAcceptInstall) {
        btnAcceptInstall.onclick = async () => {
            const banner = document.getElementById('pwaInstallBanner');
            if (deferredPrompt) {
                if (banner) banner.style.display = 'none';
                deferredPrompt.prompt();
                const { outcome } = await deferredPrompt.userChoice;
                if (outcome === 'accepted') {
                    localStorage.setItem('pwa_dismissed_v2', 'true');
                }
                deferredPrompt = null;
            } else if (isIos) {
                customAlert("Para instalar en iOS: Toca el botón Compartir (ícono cuadrado con flecha hacia arriba) en la barra del navegador y selecciona 'Agregar a inicio'.");
            } else {
                customAlert("Para instalar en tu PC o navegador: Busca el ícono de instalación (computadora con flecha o '+' dentro de un círculo) en la barra de direcciones superior del navegador.");
            }
        };
    }

    const btnCancelInstall = document.getElementById('btnCancelInstall');
    if (btnCancelInstall) {
        btnCancelInstall.onclick = () => {
            const banner = document.getElementById('pwaInstallBanner');
            if (banner) banner.style.display = 'none';
            localStorage.setItem('pwa_dismissed_v2', 'true');
        };
    }
});

window.addEventListener('appinstalled', () => {
    const banner = document.getElementById('pwaInstallBanner');
    if (banner) banner.style.display = 'none';
    localStorage.setItem('pwa_dismissed_v2', 'true');
});

// ==========================================
// REGISTRO DE SERVICE WORKER Y ACTUALIZACIONES
// ==========================================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('service-worker.js')
            .then(reg => {
                console.log('Service Worker registrado con éxito:', reg.scope);

                // Comprobar si hay una actualización esperando ser activada
                if (reg.waiting) {
                    showUpdateBanner(reg);
                }

                // Escuchar por futuras actualizaciones en segundo plano
                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed') {
                            if (navigator.serviceWorker.controller) {
                                // Hay una nueva versión lista
                                showUpdateBanner(reg);
                            }
                        }
                    });
                });
            })
            .catch(err => {
                console.error('Error al registrar el Service Worker:', err);
            });
    });

    // Recargar la página automáticamente cuando el nuevo Service Worker toma el control
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
            refreshing = true;
            window.location.reload();
        }
    });
}

function showUpdateBanner(reg) {
    const banner = document.getElementById('pwaUpdateBanner');
    if (banner) {
        banner.style.display = 'flex';

        const btnAcceptUpdate = document.getElementById('btnAcceptUpdate');
        if (btnAcceptUpdate) {
            btnAcceptUpdate.onclick = () => {
                banner.style.display = 'none';
                if (reg.waiting) {
                    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                } else {
                    window.location.reload();
                }
            };
        }

        const btnCancelUpdate = document.getElementById('btnCancelUpdate');
        if (btnCancelUpdate) {
            btnCancelUpdate.onclick = () => {
                banner.style.display = 'none';
            };
        }
    }
}

// ==========================================
// === MÓDULO DE CLIMA LOCAL (OPEN-METEO) ===
// ==========================================
let currentWeatherData = null;
let userLocation = {
    name: "San Fernando",
    lat: -34.4433,
    lon: -58.5570
};

function getWeatherCodeInfo(code) {
    if (code === 0) return { text: "Despejado", icon: "sunny" };
    if (code === 1) return { text: "Mayormente despejado", icon: "sunny" };
    if (code === 2) return { text: "Parcialmente nublado", icon: "partly_cloudy_day" };
    if (code === 3) return { text: "Nublado", icon: "cloud" };
    if (code === 45 || code === 48) return { text: "Niebla", icon: "foggy" };
    if (code >= 51 && code <= 57) return { text: "Llovizna", icon: "rainy" };
    if (code >= 61 && code <= 67) return { text: "Lluvia", icon: "rainy" };
    if (code >= 71 && code <= 77) return { text: "Nieve", icon: "weather_snowy" };
    if (code >= 80 && code <= 82) return { text: "Chubascos", icon: "rainy" };
    if (code >= 95 && code <= 99) return { text: "Tormenta", icon: "thunderstorm" };
    return { text: "Variable", icon: "cloud" };
}

function getDayNameShort(dateStr, index) {
    if (index === 0) return "HOY";
    const d = new Date(dateStr + "T12:00:00");
    const days = ["DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"];
    return days[d.getDay()] || "DÍA";
}

function renderTempInternaUI() {
    const lblTempInterna = document.getElementById('lblTempInterna');
    if (!lblTempInterna) return;

    if (globalRawTemp !== null && modoConexion !== "OFFLINE") {
        lblTempInterna.innerText = `${globalRawTemp.toFixed(1)}°C`;
        if (globalRawTemp >= 55) {
            lblTempInterna.style.color = "var(--danger)";
            lblTempInterna.style.fontWeight = "700";
        } else if (globalRawTemp >= 45) {
            lblTempInterna.style.color = "var(--warning)";
            lblTempInterna.style.fontWeight = "600";
        } else {
            lblTempInterna.style.color = "";
            lblTempInterna.style.fontWeight = "";
        }
    } else {
        lblTempInterna.innerText = "-";
        lblTempInterna.style.color = "";
        lblTempInterna.style.fontWeight = "";
    }
}

function renderThermalCardUI() {
    const lblTemp = document.getElementById('lblTemp');
    const lblTempSub = document.getElementById('lblTempSub');
    const iconTemp = document.getElementById('iconTemp');

    if (lblTemp) {
        lblTemp.innerText = globalTemp !== null ? `${globalTemp.toFixed(1)}°C` : "--°C";
        if (globalTemp !== null && globalTemp >= 27 && globalTemp <= 30) {
            lblTemp.style.color = "var(--warning)";
            if (iconTemp) iconTemp.style.color = "var(--warning)";
        } else if (globalTemp !== null && globalTemp > 30) {
            lblTemp.style.color = "var(--danger)";
            if (iconTemp) iconTemp.style.color = "var(--danger)";
        } else {
            lblTemp.style.color = "var(--accent)";
            if (iconTemp) iconTemp.style.color = "var(--text-muted)";
        }
    }

    if (lblTempSub) {
        lblTempSub.innerText = globalTodayMaxTemp !== null
            ? `Máx. hoy ${Math.round(globalTodayMaxTemp)}°C`
            : "Máx. hoy --°C";
    }
}

function evaluateWeatherThermalBoost() {
    if (!globalTempComp || globalTemp === null || globalTemp < 29.0) return;

    const isRefuerzoOn = (globalRefuerzo === 1 || globalRefuerzo === true || globalRefuerzo === "1");
    if (isRefuerzoOn) return;

    const canSendMqtt = (modoConexion === "NUBE" && typeof mqttClient !== "undefined" && mqttClient && mqttClient.isConnected());
    const canSendBle = (modoConexion === "BLE" && typeof rxCharacteristic !== "undefined" && rxCharacteristic);
    if (!canSendMqtt && !canSendBle) return;

    if (Date.now() - lastWeatherBoostSentTs < 15000) return;

    const intervalDays = globalTemp > 32.0 ? 3 : 4;
    const intervalSecs = intervalDays * 24 * 3600;
    const nowEpoch = Math.floor(Date.now() / 1000);
    const timeSinceLast = nowEpoch - (globalUltRefTs || 0);

    if (!globalUltRefTs || timeSinceLast >= intervalSecs) {
        lastWeatherBoostSentTs = Date.now();
        globalUltRefTs = nowEpoch;
        globalRefuerzo = 1;
        lastRefuerzoUserToggleTs = Date.now();

        if (currentMac) {
            localStorage.setItem(`dosimat_ult_ref_weather_${currentMac}`, String(nowEpoch));
            if (typeof db !== "undefined" && db) {
                setDoc(doc(db, "equipos", currentMac, "config", "actual"), {
                    ultimo_refuerzo_weather_ts: nowEpoch,
                    weather_temp_comp_activa: true,
                    temp_comp_activa: false
                }, { merge: true }).catch(() => {});
            }
        }

        sendCommand({ comando: "SET_REFUERZO", refuerzo: true });
        if (typeof updateUI === "function") updateUI({});
        if (typeof showToast === "function") {
            showToast(`Refuerzo activado automáticamente (Índice Térmico: ${globalTemp.toFixed(1)}°C)`);
        }
    }
}

async function fetchWeatherData(lat, lon, cityName) {
    try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&past_days=2&timezone=auto`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        currentWeatherData = data;

        renderWeatherUI(data, cityName);
        if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
    } catch (err) {
        console.warn("Error cargando clima Open-Meteo:", err);
        const cond = document.getElementById('lblWeatherCond');
        if (cond) cond.innerText = "Clima no disponible";
    }
}

function renderWeatherUI(data, cityName) {
    if (!data || !data.current) return;

    const lblCity = document.getElementById('lblWeatherCity');
    const lblCond = document.getElementById('lblWeatherCond');
    const lblTemp = document.getElementById('lblWeatherTemp');
    const lblHum = document.getElementById('lblWeatherHum');
    const iconCurr = document.getElementById('iconWeatherCurrent');
    const forecastGrid = document.getElementById('weatherForecastGrid');

    const currInfo = getWeatherCodeInfo(data.current.weather_code);

    if (lblCity) lblCity.innerText = cityName || userLocation.name;
    if (lblCond) lblCond.innerText = currInfo.text;
    if (lblTemp) lblTemp.innerText = `${Math.round(data.current.temperature_2m)}°C`;
    if (lblHum) lblHum.innerText = `Hum: ${data.current.relative_humidity_2m}%`;
    if (iconCurr) iconCurr.innerText = currInfo.icon;

    if (data.daily && Array.isArray(data.daily.time)) {
        const todayStr = (data.current && data.current.time) ? data.current.time.split('T')[0] : new Date().toISOString().split('T')[0];
        let todayIdx = data.daily.time.indexOf(todayStr);
        if (todayIdx === -1) todayIdx = data.daily.time.length >= 5 ? 2 : 0;
        data.todayIndex = todayIdx;

        // Índice Térmico: promedio de máximas de 5 días (2 atrás + hoy + 2 adelante)
        if (Array.isArray(data.daily.temperature_2m_max)) {
            const startIdx = Math.max(0, todayIdx - 2);
            const endIdx = Math.min(data.daily.temperature_2m_max.length - 1, todayIdx + 2);
            let sum = 0;
            let cnt = 0;
            for (let k = startIdx; k <= endIdx; k++) {
                const v = data.daily.temperature_2m_max[k];
                if (typeof v === "number" && !isNaN(v)) {
                    sum += v;
                    cnt++;
                }
            }
            if (cnt > 0) {
                globalTemp = sum / cnt;
            }
            if (typeof data.daily.temperature_2m_max[todayIdx] === "number") {
                globalTodayMaxTemp = data.daily.temperature_2m_max[todayIdx];
            }
            renderThermalCardUI();
            if (typeof updateSubtexto === "function") updateSubtexto();
            evaluateWeatherThermalBoost();
        }

        if (forecastGrid) {
            forecastGrid.innerHTML = "";
            for (let offset = 0; offset < 3; offset++) {
                const i = todayIdx + offset;
                if (i >= data.daily.time.length) break;
                const dayName = getDayNameShort(data.daily.time[i], offset);
                const wInfo = getWeatherCodeInfo(data.daily.weather_code[i]);
                const tMax = Math.round(data.daily.temperature_2m_max[i]);
                const tMin = Math.round(data.daily.temperature_2m_min[i]);
                const rainProb = data.daily.precipitation_probability_max ? data.daily.precipitation_probability_max[i] : 0;
                const rainMm = data.daily.precipitation_sum ? data.daily.precipitation_sum[i] : 0;

                let rainText = `${rainProb}%`;
                if (rainMm > 0) rainText += ` (${rainMm}mm)`;

                const itemEl = document.createElement('div');
                itemEl.className = "forecast-item";
                itemEl.innerHTML = `
                    <div class="forecast-day-title">${dayName}</div>
                    <span class="material-symbols-outlined forecast-icon">${wInfo.icon}</span>
                    <div class="forecast-temps">${tMax}° <span class="forecast-temps-min">/ ${tMin}°</span></div>
                    <div class="forecast-rain">
                        <span class="material-symbols-outlined" style="font-size: 0.82rem;">water_drop</span>
                        <span>${rainText}</span>
                    </div>
                `;
                forecastGrid.appendChild(itemEl);
            }
        }
    }
}

function updateLocationDisplay() {
    const lblName = document.getElementById('lblCurrentLocationName');
    const lblCoords = document.getElementById('lblCurrentLocationCoords');
    if (lblName) lblName.innerText = userLocation.name || "San Fernando";
    if (lblCoords) lblCoords.innerText = `${userLocation.lat}°, ${userLocation.lon}°`;
}

async function saveUserLocationCloud() {
    if (currentMac) localStorage.setItem(`dosimat_location_${currentMac}`, JSON.stringify(userLocation));
    localStorage.setItem("dosimat_location", JSON.stringify(userLocation));

    if (!currentMac || typeof db === "undefined" || !db) return;
    try {
        const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
        await setDoc(cfgRef, {
            ubicacion: userLocation,
            config_version: Date.now()
        }, { merge: true });

        await setDoc(doc(db, "equipos", currentMac), {
            userLocation: userLocation,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch(e) {
        console.warn("Error guardando userLocation en Firestore:", e);
    }
}

function syncEquipmentLocation(mac) {
    if (!mac) return;
    try {
        const saved = localStorage.getItem(`dosimat_location_${mac}`) || localStorage.getItem("dosimat_location");
        if (saved) {
            userLocation = JSON.parse(saved);
            updateLocationDisplay();
            fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
        }
    } catch(e) {}

    if (typeof db !== "undefined" && db) {
        getDoc(doc(db, "equipos", mac)).then(snap => {
            if (snap.exists()) {
                const eqData = snap.data();
                if (eqData.userLocation && eqData.userLocation.lat) {
                    userLocation = eqData.userLocation;
                    localStorage.setItem(`dosimat_location_${mac}`, JSON.stringify(userLocation));
                    updateLocationDisplay();
                    fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
                }
            }
        }).catch(()=>{});
    }
}

async function saveBidonConfigCloud() {
    if (currentMac) localStorage.setItem(`dosimat_bidon_config_${currentMac}`, JSON.stringify(bidonConfig));
    localStorage.setItem("dosimat_bidon_config", JSON.stringify(bidonConfig));

    // Sincronizar parámetros de bidón y umbrales de alerta directamente con el hardware ESP32
    try {
        const bTotal = Math.max(1, bidonConfig.totalBidones || 1);
        const dosisL = bidonConfig.dosisLitros || 2.0;
        const lBase = (bidonConfig.litrosBase !== undefined) ? bidonConfig.litrosBase : (bTotal * 27.0);
        const aDias = parseInt(bidonConfig.alertaMinDias) || 5;
        const aLitrosPorBidon = (bidonConfig.alertaMinLitrosPorBidon !== undefined)
            ? parseFloat(bidonConfig.alertaMinLitrosPorBidon)
            : ((parseFloat(bidonConfig.alertaMinLitros) || 4.0) / bTotal);
        const aLitrosTotal = (bidonConfig.alertaMinLitros !== undefined)
            ? parseFloat(bidonConfig.alertaMinLitros)
            : (aLitrosPorBidon * bTotal);
        const dAcum = parseFloat(bidonConfig.dosisAcumuladasHardware) || 0.0;

        sendCommand({
            comando: "SET_BIDON_CONFIG",
            totalBidones: bTotal,
            dosisLitros: dosisL,
            litrosBase: lBase,
            alertaMinDias: aDias,
            alertaMinLitros: aLitrosTotal,
            dosis_acumuladas: dAcum
        }, true);
    } catch(e) {}

    if (!currentMac || typeof db === "undefined" || !db) return;
    try {
        const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
        await setDoc(cfgRef, {
            bidon: bidonConfig,
            bidon_total_bidones: bidonConfig.totalBidones,
            bidon_dosis_litros: bidonConfig.dosisLitros,
            bidon_fecha_recarga: bidonConfig.fechaRecarga,
            bidon_dosis_acum: bidonConfig.dosisAcumuladasHardware,
            config_version: Date.now()
        }, { merge: true });

        await setDoc(doc(db, "equipos", currentMac), {
            bidonConfig: bidonConfig,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch(e) {
        console.warn("Error guardando bidonConfig en Firestore:", e);
    }
}

async function savePoolDimsCloud() {
    if (currentMac) localStorage.setItem(`dosimat_pool_dims_${currentMac}`, JSON.stringify(poolDims));
    localStorage.setItem("dosimat_pool_dims", JSON.stringify(poolDims));

    if (!currentMac || typeof db === "undefined" || !db) return;
    try {
        const cfgRef = doc(db, "equipos", currentMac, "config", "actual");
        await setDoc(cfgRef, {
            piscina: poolDims,
            config_version: Date.now()
        }, { merge: true });

        await setDoc(doc(db, "equipos", currentMac), {
            poolDims: poolDims,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch(e) {
        console.warn("Error guardando poolDims en Firestore:", e);
    }
}

function initWeatherModule() {
    try {
        const key = currentMac ? `dosimat_location_${currentMac}` : "dosimat_location";
        const saved = localStorage.getItem(key) || localStorage.getItem("dosimat_location");
        if (saved) {
            userLocation = JSON.parse(saved);
        }
    } catch(e) {}

    updateLocationDisplay();
    fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);

    // Botón refrescar clima
    const btnRef = document.getElementById('btnRefreshWeather');
    if (btnRef) {
        btnRef.onclick = () => {
            showToast("Actualizando pronóstico...");
            fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
        };
    }

    // Botón GPS
    const btnGps = document.getElementById('btnDetectGPS');
    if (btnGps) {
        btnGps.onclick = () => {
            if (!("geolocation" in navigator)) {
                customAlert("Geolocalización no soportada en este navegador.");
                return;
            }
            showToast("Detectando ubicación GPS...");
            navigator.geolocation.getCurrentPosition(async (pos) => {
                const lat = pos.coords.latitude;
                const lon = pos.coords.longitude;
                let foundName = "Mi Ubicación";
                try {
                    const rev = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=es`);
                    const revJson = await rev.json();
                    if (revJson.city || revJson.locality) {
                        foundName = revJson.city || revJson.locality;
                    }
                } catch(err) {}

                userLocation = {
                    name: foundName,
                    lat: parseFloat(lat.toFixed(4)),
                    lon: parseFloat(lon.toFixed(4))
                };
                saveUserLocationCloud();
                updateLocationDisplay();
                fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
                showToast(`Ubicación establecida: ${foundName}`);
            }, (err) => {
                customAlert("No se pudo obtener la ubicación GPS: " + err.message, "GPS Error");
            }, { timeout: 10000 });
        };
    }

    // Buscador manual de ciudades
    const inpSearch = document.getElementById('inpSearchCity');
    const btnSearch = document.getElementById('btnSearchCity');
    const dropResults = document.getElementById('citySearchResults');

    const doSearch = async () => {
        const query = (inpSearch ? inpSearch.value : "").trim();
        if (!query || query.length < 2) {
            customAlert("Ingresa al menos 2 letras para buscar una ciudad.");
            return;
        }
        try {
            showToast("Buscando ciudades...");
            const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=es&format=json`);
            const data = await res.json();
            if (!data.results || data.results.length === 0) {
                if (dropResults) {
                    dropResults.innerHTML = `<div class="city-search-item" style="color: var(--text-muted);">No se encontraron resultados para "${escapeHtml(query)}"</div>`;
                    dropResults.style.display = "block";
                }
                return;
            }

            if (dropResults) {
                dropResults.innerHTML = "";
                data.results.forEach(city => {
                    const item = document.createElement('div');
                    item.className = "city-search-item";
                    const admin = city.admin1 ? `${city.admin1}, ` : "";
                    const country = city.country || "";
                    item.innerHTML = `
                        <span class="city-search-name">${escapeHtml(city.name)}</span>
                        <span class="city-search-country">${escapeHtml(admin + country)} (${city.latitude.toFixed(2)}°, ${city.longitude.toFixed(2)}°)</span>
                    `;
                    item.onclick = () => {
                        userLocation = {
                            name: city.name,
                            lat: parseFloat(city.latitude.toFixed(4)),
                            lon: parseFloat(city.longitude.toFixed(4))
                        };
                        saveUserLocationCloud();
                        updateLocationDisplay();
                        fetchWeatherData(userLocation.lat, userLocation.lon, userLocation.name);
                        dropResults.style.display = "none";
                        if (inpSearch) inpSearch.value = "";
                        showToast(`Ciudad seleccionada: ${city.name}`);
                    };
                    dropResults.appendChild(item);
                });
                dropResults.style.display = "block";
            }
        } catch(err) {
            console.error("Error buscando ciudad:", err);
            customAlert("Error al buscar la ciudad en Open-Meteo.");
        }
    };

    if (btnSearch) btnSearch.onclick = doSearch;
    if (inpSearch) {
        inpSearch.onkeydown = (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                doSearch();
            }
        };
    }

    document.addEventListener('click', (e) => {
        if (dropResults && !dropResults.contains(e.target) && e.target !== inpSearch && e.target !== btnSearch) {
            dropResults.style.display = "none";
        }
    });

    const chkWeather = document.getElementById('chkWeatherAlerts');
    if (chkWeather) {
        const savedAlerts = localStorage.getItem("dosimat_weather_alerts");
        if (savedAlerts !== null) chkWeather.checked = (savedAlerts === "true");
        chkWeather.onchange = () => {
            localStorage.setItem("dosimat_weather_alerts", chkWeather.checked ? "true" : "false");
            if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
            if (typeof updatePanelEstadoBadges === "function") updatePanelEstadoBadges();
        };
        updatePanelEstadoBadges();
    }
}

// Iniciar módulo de clima al cargar
if (document.readyState === "loading") {
    document.addEventListener('DOMContentLoaded', initWeatherModule);
} else {
    initWeatherModule();
}

// =========================================================================
// === MÓDULO DE CALCULADORA DE PISCINA Y ESTIMADOR DE NIVEL DE BIDÓN ===
// =========================================================================

let bidonConfig = {
    totalBidones: 1,
    litrosPorBidon: 27.0,
    dosisLitros: 2.0,
    dosisAcumuladasHardware: 0.0,
    litrosBase: 27.0,
    fechaRecarga: "",
    bidonesRecargados: 1,
    alertaMinDias: 5,
    alertaMinLitrosPorBidon: 4.0,
    alertaMinLitros: 4.0
};

let poolDims = {
    ancho: 4.0,
    largo: 8.0,
    prof: 1.5
};

function calcularNivelBidonActual() {
    const bTotal = Math.max(1, bidonConfig.totalBidones || 1);
    const dosisAcum = Math.max(0, bidonConfig.dosisAcumuladasHardware || 0.0);
    const dosisL = bidonConfig.dosisLitros || 2.0;
    const baseCargada = (bidonConfig.litrosBase !== undefined) ? bidonConfig.litrosBase : (bTotal * 27.0);
    const litrosConsumidos = dosisAcum * dosisL;
    const litrosRestantes = Math.max(0, baseCargada - litrosConsumidos);
    const litrosPorBidon = litrosRestantes / bTotal;
    const percentVisual = Math.min(100, Math.max(0, Math.round((litrosPorBidon / 32.0) * 100)));
    return {
        bTotal,
        litrosRestantes,
        litrosPorBidon,
        percentVisual,
        dosisAcum,
        dosisL
    };
}

function aplicarRecargaCloro(bRepuestos, fechaStr, deliveryId = null, tipo = "Reposición Programada") {
    const totalBidonesConfig = Math.max(1, bidonConfig.totalBidones || 1);

    // 1. Litros restantes previos (Remanente en el equipo al momento del recambio)
    const prev = calcularNivelBidonActual();
    const remanentePrevio = Math.max(0, prev.litrosRestantes);

    // 2. Bidones efectivos a incorporar al equipo (acotados a la capacidad instalada física)
    const bidonesEfectivos = (tipo === "Reposición Programada") 
        ? Math.min(totalBidonesConfig, bRepuestos) 
        : bRepuestos;

    const litrosAgregados = bidonesEfectivos * 27.0;

    // 3. Capacidad física máxima (32.0 L por bidón instalado). Si hay excedente sobre 32L/bidón, se descarta (vuelco a pileta)
    const maxCapacidadFisica = totalBidonesConfig * 32.0;
    const nuevosLitrosRestantes = Math.min(maxCapacidadFisica, remanentePrevio + litrosAgregados);

    // 4. Actualizar estado local (preservando siempre totalBidones)
    bidonConfig.totalBidones = totalBidonesConfig;
    bidonConfig.litrosBase = nuevosLitrosRestantes;
    bidonConfig.bidonesRecargados = bidonesEfectivos;
    bidonConfig.fechaRecarga = fechaStr;
    bidonConfig.dosisAcumuladasHardware = 0.0;
    bidonConfig.ultimaRecargaFecha = fechaStr;
    bidonConfig.ultimaRecargaLitros = litrosAgregados;
    bidonConfig.ultimaRecargaBidones = bidonesEfectivos;
    bidonConfig.ultimaRecargaTipo = tipo;

    if (deliveryId) {
        localStorage.setItem("dosimat_last_applied_pro_delivery_id", deliveryId);
    }
    saveBidonConfigCloud();

    // 5. Enviar comando de reset de contador al ESP32 (o encolar si aún está verificando/offline)
    const canSendNow = (modoConexion === "NUBE" && typeof mqttClient !== "undefined" && mqttClient && mqttClient.isConnected()) ||
                       (modoConexion === "BLE" && typeof rxCharacteristic !== "undefined" && rxCharacteristic);
    if (canSendNow) {
        if (currentMac) localStorage.removeItem(`dosimat_pending_hw_refill_${currentMac}`);
        sendCommand({ comando: "RESET_CONTADOR_DOSIS" });
    } else {
        if (currentMac) localStorage.setItem(`dosimat_pending_hw_refill_${currentMac}`, "1");
        sendCommand({ comando: "RESET_CONTADOR_DOSIS" }, true);
    }

    if (typeof renderBidonUI === "function") {
        renderBidonUI();
    }

    return {
        totalBidones: totalBidonesConfig,
        remanentePrevio,
        litrosAgregados,
        nuevosLitrosRestantes,
        capTotal: maxCapacidadFisica,
        nuevasDosisAcum: 0.0
    };
}

function renderBidonUI() {
    const lblLitros = document.getElementById('lblBidonLitros');
    const lblNivelPorBidon = document.getElementById('lblBidonNivelPorBidon');
    const lblDias = document.getElementById('lblBidonDias');
    const lblDosisAcum = document.getElementById('lblBidonDosisAcum');
    const lblCapacidad = document.getElementById('lblBidonCapacidad');
    const lblPercent = document.getElementById('lblBidonPercent');
    const liquidEl = document.getElementById('bidonLiquid');
    const lblUltimaRecarga = document.getElementById('lblBidonUltimaRecarga');

    const nivel = calcularNivelBidonActual();

    if (lblLitros) lblLitros.innerText = `${nivel.litrosRestantes.toFixed(1)} L`;
    if (lblNivelPorBidon) lblNivelPorBidon.innerText = `${nivel.litrosPorBidon.toFixed(1)} L / bidón`;
    if (lblPercent) lblPercent.innerText = `${nivel.litrosRestantes.toFixed(1)} L`;
    if (liquidEl) liquidEl.style.height = `${nivel.percentVisual}%`;
    if (lblDosisAcum) lblDosisAcum.innerText = `${nivel.dosisAcum.toFixed(1)} dosis`;
    if (lblCapacidad) {
        const isReplenishClient = proClientState.isLinked && (proClientState.clientDoc?.esClienteReposicion !== false);
        lblCapacidad.innerText = `${nivel.bTotal} ${nivel.bTotal === 1 ? 'Bidón' : 'Bidones'}${isReplenishClient ? ' (Plan Pro)' : ''}`;
    }

    if (lblUltimaRecarga) {
        const fRaw = bidonConfig.ultimaRecargaFecha || bidonConfig.fechaRecarga;
        if (fRaw) {
            let fTxt = fRaw;
            try {
                const parts = fRaw.split('-');
                if (parts.length === 3) fTxt = `${parts[2]}/${parts[1]}/${parts[0]}`;
            } catch(e){}
            const bCant = bidonConfig.ultimaRecargaBidones || bidonConfig.bidonesRecargados || bidonConfig.totalBidones || 1;
            const bTxt = `${bCant} ${bCant === 1 ? 'bidón' : 'bidones'}`;
            let tipoTxt = bidonConfig.ultimaRecargaTipo || 'Reposición Programada';
            if (tipoTxt === 'Reposición Oficial') tipoTxt = 'Reposición Programada';
            if (tipoTxt === 'Recarga Manual (Emergencia)') tipoTxt = 'Recarga Manual';
            lblUltimaRecarga.innerText = `${fTxt} (${bTxt} • ${tipoTxt})`;
        } else {
            lblUltimaRecarga.innerText = "Sin registros";
        }
    }

    // Calcular autonomía en días
    let totalDosisPorSemana = 0;
    try {
        const progs = (typeof obtenerListaProgramas === "function") ? obtenerListaProgramas() : [];
        progs.forEach(p => {
            if (p.dosifica && p.duracion > 0 && p.dias) {
                totalDosisPorSemana += (p.dias.length || 0);
            }
        });
    } catch(e) {}

    const dosisPorDia = totalDosisPorSemana > 0 ? (totalDosisPorSemana / 7.0) : 1.0;
    const consumoDiarioLitros = dosisPorDia * nivel.dosisL;
    const diasEstimados = (consumoDiarioLitros > 0) ? Math.round(nivel.litrosRestantes / consumoDiarioLitros) : 0;

    if (lblDias) {
        lblDias.innerText = diasEstimados > 0 ? `~${diasEstimados} días` : (nivel.litrosRestantes === 0 ? "0 días" : "-- días");
    }

    if (typeof evaluarAlertasSistema === "function") evaluarAlertasSistema();
}

function initPoolCalculator() {
    try {
        const saved = localStorage.getItem("dosimat_pool_dims");
        if (saved) poolDims = Object.assign(poolDims, JSON.parse(saved));
        const savedBidon = localStorage.getItem("dosimat_bidon_config");
        if (savedBidon) bidonConfig = Object.assign(bidonConfig, JSON.parse(savedBidon));
    } catch(e) {}

    const inpAncho = document.getElementById('inpPoolAncho');
    const inpLargo = document.getElementById('inpPoolLargo');
    const inpProf = document.getElementById('inpPoolProf');
    const inpDosisLitros = document.getElementById('inpDosisConfigLitros');
    if (inpAncho) inpAncho.value = poolDims.ancho;
    if (inpLargo) inpLargo.value = poolDims.largo;
    if (inpProf) inpProf.value = poolDims.prof;
    if (inpDosisLitros) inpDosisLitros.value = bidonConfig.dosisLitros;

    const recalcularPiscina = () => {
        const parseCoord = (inp, fallback = 0) => {
            if (!inp || !inp.value) return fallback;
            const clean = String(inp.value).replace(',', '.');
            const n = parseFloat(clean);
            return isNaN(n) ? fallback : n;
        };

        const a = parseCoord(inpAncho, 0);
        const l = parseCoord(inpLargo, 0);
        const p = parseCoord(inpProf, 0);
        const dL = parseCoord(inpDosisLitros, 2.0);

        poolDims = { ancho: a, largo: l, prof: p };
        bidonConfig.dosisLitros = dL;
        savePoolDimsCloud();
        saveBidonConfigCloud();

        const volM3 = a * l * p;
        const volLitros = Math.round(volM3 * 1000);
        const dosisSugeridaVerano = (volLitros / 20000.0).toFixed(1);

        const lblVol = document.getElementById('lblPoolVolumen');
        const lblSugerida = document.getElementById('lblPoolDosisSugerida');
        const lblAgua = document.getElementById('lblPoolDosisAgua');
        if (lblVol) lblVol.innerText = `${volLitros.toLocaleString('es-AR')} Litros (${volM3.toFixed(1)} m³)`;
        if (lblSugerida) lblSugerida.innerText = `${dosisSugeridaVerano} L / día`;
        if (lblAgua) {
            const dosisAgua = (dL * 1.2).toFixed(1);
            lblAgua.innerText = `${dosisAgua} L (+20%)`;
        }

        renderBidonUI();
    };

    if (inpAncho) inpAncho.oninput = recalcularPiscina;
    if (inpLargo) inpLargo.oninput = recalcularPiscina;
    if (inpProf) inpProf.oninput = recalcularPiscina;
    if (inpDosisLitros) inpDosisLitros.oninput = recalcularPiscina;

    const btnIncProf = document.getElementById('btnIncPoolProf');
    const btnDecProf = document.getElementById('btnDecPoolProf');
    if (btnIncProf && inpProf) {
        btnIncProf.onclick = () => {
            let val = parseFloat(String(inpProf.value).replace(',', '.')) || 1.5;
            val = Math.min(10.0, Math.round((val + 0.1) * 10) / 10);
            inpProf.value = val.toFixed(1);
            recalcularPiscina();
        };
    }
    if (btnDecProf && inpProf) {
        btnDecProf.onclick = () => {
            let val = parseFloat(String(inpProf.value).replace(',', '.')) || 1.5;
            val = Math.max(0.3, Math.round((val - 0.1) * 10) / 10);
            inpProf.value = val.toFixed(1);
            recalcularPiscina();
        };
    }

    const btnIncDosis = document.getElementById('btnIncDosisLitros');
    const btnDecDosis = document.getElementById('btnDecDosisLitros');
    if (btnIncDosis && inpDosisLitros) {
        btnIncDosis.onclick = () => {
            let val = parseFloat(String(inpDosisLitros.value).replace(',', '.')) || 2.0;
            val = Math.min(20.0, Math.round((val + 0.1) * 10) / 10);
            inpDosisLitros.value = val.toFixed(1);
            recalcularPiscina();
        };
    }
    if (btnDecDosis && inpDosisLitros) {
        btnDecDosis.onclick = () => {
            let val = parseFloat(String(inpDosisLitros.value).replace(',', '.')) || 2.0;
            val = Math.max(0.1, Math.round((val - 0.1) * 10) / 10);
            inpDosisLitros.value = val.toFixed(1);
            recalcularPiscina();
        };
    }

    const btnToggleCalc = document.getElementById('btnTogglePoolCalc');
    const calcBody = document.getElementById('poolCalcBody');
    const iconToggleCalc = document.getElementById('iconToggleCalc');
    if (btnToggleCalc && calcBody) {
        btnToggleCalc.onclick = (e) => {
            if (e.target.closest('.btn-help')) return;
            const isHidden = (calcBody.style.display === "none");
            calcBody.style.display = isHidden ? "block" : "none";
            if (iconToggleCalc) iconToggleCalc.innerText = isHidden ? "expand_less" : "expand_more";
        };
    }

    const btnToggleTiempos = document.getElementById('btnToggleTiempos');
    const tiemposBody = document.getElementById('tiemposDosificadorBody');
    const iconToggleTiempos = document.getElementById('iconToggleTiempos');
    if (btnToggleTiempos && tiemposBody) {
        btnToggleTiempos.onclick = (e) => {
            if (e.target.closest('.btn-help')) return;
            const isHidden = (tiemposBody.style.display === "none");
            tiemposBody.style.display = isHidden ? "block" : "none";
            if (iconToggleTiempos) iconToggleTiempos.innerText = isHidden ? "expand_less" : "expand_more";
        };
    }

    recalcularPiscina();
}

function initBidonModule() {
    try {
        const key = currentMac ? `dosimat_bidon_config_${currentMac}` : "dosimat_bidon_config";
        const savedBidon = localStorage.getItem(key) || localStorage.getItem("dosimat_bidon_config");
        if (savedBidon) bidonConfig = Object.assign(bidonConfig, JSON.parse(savedBidon));
    } catch(e) {}

    // Modal Recarga
    const modalRecarga = document.getElementById('modalRecargaBidon');
    const btnOpenRecarga = document.getElementById('btnOpenModalRecarga');
    const btnCancelRecarga = document.getElementById('btnCancelRecarga');
    const btnConfirmRecarga = document.getElementById('btnConfirmRecarga');
    const inpRecargaBidones = document.getElementById('inpRecargaBidones');
    const inpRecargaFecha = document.getElementById('inpRecargaFecha');
    const lblRecargaLitrosCalc = document.getElementById('lblRecargaLitrosCalc');

    if (btnOpenRecarga && modalRecarga) {
        btnOpenRecarga.onclick = () => {
            if (inpRecargaBidones) inpRecargaBidones.value = bidonConfig.totalBidones || 1;
            if (inpRecargaFecha) inpRecargaFecha.value = new Date().toISOString().split('T')[0];
            if (lblRecargaLitrosCalc) {
                const bCount = parseFloat(inpRecargaBidones ? inpRecargaBidones.value : 1) || 1;
                lblRecargaLitrosCalc.innerText = `= ${(bCount * 27.0).toFixed(1)} Litros`;
            }

            const boxAvisoManual = document.getElementById('boxAvisoRecargaManualPro');
            const isReplenishClient = proClientState.isLinked && (proClientState.clientDoc?.esClienteReposicion !== false);
            if (boxAvisoManual) {
                boxAvisoManual.style.display = isReplenishClient ? 'block' : 'none';
            }

            modalRecarga.style.display = 'flex';
        };
    }

    if (inpRecargaBidones && lblRecargaLitrosCalc) {
        inpRecargaBidones.oninput = () => {
            const bCount = parseFloat(inpRecargaBidones.value) || 0;
            lblRecargaLitrosCalc.innerText = `= ${(bCount * 27.0).toFixed(1)} Litros`;
        };
    }

    if (btnCancelRecarga && modalRecarga) {
        btnCancelRecarga.onclick = () => { modalRecarga.style.display = 'none'; };
    }

    if (btnConfirmRecarga && modalRecarga) {
        btnConfirmRecarga.onclick = () => {
            const bRepuestos = parseFloat(inpRecargaBidones ? inpRecargaBidones.value : 1) || 1;
            const fechaStr = inpRecargaFecha ? inpRecargaFecha.value : new Date().toISOString().split('T')[0];
            const tipoRecarga = "Recarga Manual";

            const res = aplicarRecargaCloro(bRepuestos, fechaStr, null, tipoRecarga);

            modalRecarga.style.display = 'none';
            showToast(`Recarga manual guardada: +${res.litrosAgregados.toFixed(1)} L (${fechaStr})`);
        };
    }

    // Modal Ajustar Nivel
    const modalAjustar = document.getElementById('modalAjustarBidon');
    const btnOpenAjustar = document.getElementById('btnOpenModalAjustarBidon');
    const btnCancelAjustar = document.getElementById('btnCancelAjustarBidon');
    const btnConfirmAjustar = document.getElementById('btnConfirmAjustarBidon');
    const inpTotalBidones = document.getElementById('inpTotalBidonesInstalados');
    const lblAjusteCapacidadLitros = document.getElementById('lblAjusteCapacidadLitros');
    const rngAjuste = document.getElementById('rngAjusteNivel');
    const lblAjusteVal = document.getElementById('lblAjusteNivelVal');
    const lblAjusteLitros = document.getElementById('lblAjusteNivelLitros');
    const inpAlertaDias = document.getElementById('inpAlertaMinDias');
    const inpAlertaLitros = document.getElementById('inpAlertaMinLitros');

    const updateAjustePreview = () => {
        const bTotal = parseFloat(inpTotalBidones ? inpTotalBidones.value : 1) || 1;
        const litrosPorBidon = parseFloat(rngAjuste ? rngAjuste.value : 27.0) || 0;
        const capNominal = bTotal * 27.0;
        const totalLitros = (litrosPorBidon * bTotal).toFixed(1);
        if (lblAjusteCapacidadLitros) lblAjusteCapacidadLitros.innerText = `= ${capNominal.toFixed(1)} Litros (Nominal)`;
        if (lblAjusteVal) lblAjusteVal.innerText = `${litrosPorBidon.toFixed(1)} L / bidón`;
        if (lblAjusteLitros) lblAjusteLitros.innerText = `Total: ${totalLitros} Litros (${bTotal} ${bTotal > 1 ? 'bidones' : 'bidón'})`;
    };

    if (btnOpenAjustar && modalAjustar) {
        btnOpenAjustar.onclick = () => {
            const bTotal = Math.max(1, bidonConfig.totalBidones || 1);
            if (inpTotalBidones) inpTotalBidones.value = bTotal;
            if (inpAlertaDias) inpAlertaDias.value = bidonConfig.alertaMinDias || 5;
            const aLitrosPorBidon = (bidonConfig.alertaMinLitrosPorBidon !== undefined)
                ? parseFloat(bidonConfig.alertaMinLitrosPorBidon)
                : ((parseFloat(bidonConfig.alertaMinLitros) || 4.0) / bTotal);
            if (inpAlertaLitros) inpAlertaLitros.value = aLitrosPorBidon.toFixed(1);

            // Bloqueo de capacidad por plan oficial de Dosimat Pro
            const boxProLock = document.getElementById('boxBidonesGestionadosPro');
            const lblProLockCant = document.getElementById('lblProCantBidonesFijada');
            const btnDesvincular = document.getElementById('btnDesvincularRepoDesdeAjuste');
            const isReplenishClient = proClientState.isLinked && (proClientState.clientDoc?.esClienteReposicion !== false);
            const isStaffOrTech = (typeof userEsTecnicoOAdmin !== 'undefined' && userEsTecnicoOAdmin) || (localStorage.getItem("dosimat_user_role") === "tecnico" || localStorage.getItem("dosimat_user_role") === "super_admin");

            if (isReplenishClient) {
                if (boxProLock) boxProLock.style.display = 'block';
                if (lblProLockCant) lblProLockCant.innerText = bTotal;
                if (btnDesvincular) btnDesvincular.style.display = 'inline-block';
                if (inpTotalBidones) {
                    inpTotalBidones.disabled = !isStaffOrTech;
                    inpTotalBidones.title = !isStaffOrTech ? "Capacidad fijada por tu plan de reposición" : "Modo Técnico habilitado";
                }
            } else {
                if (boxProLock) boxProLock.style.display = 'none';
                if (btnDesvincular) btnDesvincular.style.display = 'none';
                if (inpTotalBidones) {
                    inpTotalBidones.disabled = false;
                    inpTotalBidones.title = "";
                }
            }

            const nivel = calcularNivelBidonActual();
            const litrosPorBidonActual = Math.min(32.0, Math.max(0, nivel.litrosPorBidon));

            if (rngAjuste) rngAjuste.value = litrosPorBidonActual.toFixed(1);
            updateAjustePreview();
            modalAjustar.style.display = 'flex';
        };
    }

    const btnDesvincularAjuste = document.getElementById('btnDesvincularRepoDesdeAjuste');
    if (btnDesvincularAjuste) {
        btnDesvincularAjuste.onclick = async () => {
            const confirmed = await customConfirm(
                "¿Estás seguro de desvincular este equipo del servicio de reposición automática? Podrás gestionar la capacidad de los bidones y las recargas de forma 100% manual.",
                "Desvincular Reposición",
                "Desvincular",
                "Cancelar"
            );
            if (confirmed) {
                if (currentMac) {
                    localStorage.removeItem("dosimat_pro_client_id_" + currentMac);
                    localStorage.removeItem("dosimat_pro_email_" + currentMac);
                    localStorage.setItem("dosimat_ignorar_banner_repo_" + currentMac, 'true');
                    if (typeof db !== "undefined" && db) {
                        try {
                            updateDoc(doc(db, "equipos", currentMac), { pro_client_id: null, pro_client_mail: null, pro_client_nombre: null }).catch(()=>{});
                        } catch(e) {}
                    }
                }
                localStorage.removeItem("dosimat_pro_client_id");
                localStorage.removeItem("dosimat_pro_email");
                proClientState.isLinked = false;
                proClientState.clientDoc = null;
                proClientState.clientId = null;
                proClientState.searchedEmail = "";
                proClientState.customEmail = "";
                syncDosimatProClient();
                if (modalAjustar) modalAjustar.style.display = 'none';
                showToast("Equipo desvinculado. Ahora podés configurar tus bidones y recambios manualmente.");
            }
        };
    }

    if (inpTotalBidones) inpTotalBidones.oninput = updateAjustePreview;
    if (rngAjuste) rngAjuste.oninput = updateAjustePreview;

    if (btnCancelAjustar && modalAjustar) {
        btnCancelAjustar.onclick = () => { modalAjustar.style.display = 'none'; };
    }

    if (btnConfirmAjustar && modalAjustar) {
        btnConfirmAjustar.onclick = () => {
            const bTotal = parseFloat(inpTotalBidones ? inpTotalBidones.value : 1) || 1;
            const litrosPorBidon = parseFloat(rngAjuste ? rngAjuste.value : 27.0) || 0;
            const aDias = parseInt(inpAlertaDias ? inpAlertaDias.value : 5) || 5;
            const aLitrosPorBidon = parseFloat(inpAlertaLitros ? inpAlertaLitros.value : 4.0) || 4.0;
            const aLitrosTotal = aLitrosPorBidon * bTotal;

            const litrosRestantesDeseados = litrosPorBidon * bTotal;

            bidonConfig.totalBidones = bTotal;
            bidonConfig.litrosBase = litrosRestantesDeseados;
            bidonConfig.dosisAcumuladasHardware = 0.0;
            bidonConfig.alertaMinDias = aDias;
            bidonConfig.alertaMinLitrosPorBidon = aLitrosPorBidon;
            bidonConfig.alertaMinLitros = aLitrosTotal;

            saveBidonConfigCloud();

            // Enviar reset de contador al ESP32 porque la base cargada ya refleja el total exacto deseado
            sendCommand({ comando: "RESET_CONTADOR_DOSIS" });

            renderBidonUI();
            modalAjustar.style.display = 'none';
            showToast(`Nivel ajustado: ${litrosPorBidon.toFixed(1)} L/bidón (${litrosRestantesDeseados.toFixed(1)} L totales)`);
        };
    }

    // Modal Solicitar Reposición de Cloro
    const modalSolicitar = document.getElementById('modalSolicitarReposicion');
    const btnOpenSolicitar = document.getElementById('btnOpenModalSolicitarCloro');
    const btnCloseSolicitar = document.getElementById('btnCloseModalSolicitarCloro');
    const inpSolCant = document.getElementById('inpSolCantBidones');
    const lblSolLitrosTotal = document.getElementById('lblSolLitrosTotal');
    const lblSolNivelActual = document.getElementById('lblSolNivelActual');
    const lblSolAutonomia = document.getElementById('lblSolAutonomia');
    const btnSolWsp = document.getElementById('btnSolWsp');
    const btnSolEmail = document.getElementById('btnSolEmail');
    const btnSolPortal = document.getElementById('btnSolPortal');

    const updateSolPreview = () => {
        const cant = parseInt(inpSolCant ? inpSolCant.value : 1) || 1;
        if (lblSolLitrosTotal) lblSolLitrosTotal.innerText = `= ${(cant * 27.0).toFixed(1)} Litros`;
    };

    if (inpSolCant) inpSolCant.oninput = updateSolPreview;

    if (btnOpenSolicitar && modalSolicitar) {
        btnOpenSolicitar.onclick = () => {
            const nivel = calcularNivelBidonActual();

            let totalDosisPorSemana = 0;
            try {
                const progs = (typeof obtenerListaProgramas === "function") ? obtenerListaProgramas() : [];
                progs.forEach(p => {
                    if (p.dosifica && p.duracion > 0 && p.dias) {
                        totalDosisPorSemana += (p.dias.length || 0);
                    }
                });
            } catch(e) {}
            const dosisPorDia = totalDosisPorSemana > 0 ? (totalDosisPorSemana / 7.0) : 1.0;
            const consumoDiarioLitros = dosisPorDia * (bidonConfig.dosisLitros || 2.0);
            const diasEstimados = (consumoDiarioLitros > 0) ? Math.round(nivel.litrosRestantes / consumoDiarioLitros) : 0;

            if (lblSolNivelActual) lblSolNivelActual.innerText = `${nivel.litrosRestantes.toFixed(1)} L (${nivel.litrosPorBidon.toFixed(1)} L/bidón)`;
            if (lblSolAutonomia) lblSolAutonomia.innerText = diasEstimados > 0 ? `~${diasEstimados} días` : (nivel.litrosRestantes === 0 ? "0 días" : "-- días");
            if (inpSolCant) inpSolCant.value = bidonConfig.totalBidones || 1;
            updateSolPreview();

            modalSolicitar.style.display = 'flex';
        };
    }

    if (btnCloseSolicitar && modalSolicitar) {
        btnCloseSolicitar.onclick = () => { modalSolicitar.style.display = 'none'; };
    }

    if (btnSolWsp) {
        btnSolWsp.onclick = () => {
            const cant = parseInt(inpSolCant ? inpSolCant.value : 1) || 1;
            const litros = (cant * 27.0).toFixed(1);
            const nivel = calcularNivelBidonActual();
            const mac = currentMac || "No vinculada";
            
            const u = (typeof auth !== "undefined" && auth.currentUser) ? auth.currentUser : null;
            const userName = (u && u.displayName) ? u.displayName : (document.getElementById('lblUserName')?.innerText || "Cliente");
            const userEmail = (u && u.email) ? u.email : "Sin email";
            const wspNum = globalSoporteWsp || "5491153074195";

            const texto = `Hola! Quisiera solicitar la reposición de *${cant} bidón(es)* (${litros} Litros de cloro) para mi equipo Dosimat.\n\n📍 *Datos del Cliente y Equipo:*\n• Nombre: ${userName}\n• Email: ${userEmail}\n• MAC: ${mac}\n• Nivel actual: ${nivel.litrosRestantes.toFixed(1)} L (${nivel.litrosPorBidon.toFixed(1)} L/bidón)\n\nMuchas gracias!`;
            window.open(`https://wa.me/${wspNum}?text=${encodeURIComponent(texto)}`, '_blank');
        };
    }

    if (btnSolEmail) {
        btnSolEmail.onclick = () => {
            const cant = parseInt(inpSolCant ? inpSolCant.value : 1) || 1;
            const litros = (cant * 27.0).toFixed(1);
            const nivel = calcularNivelBidonActual();
            const mac = currentMac || "No vinculada";
            
            const u = (typeof auth !== "undefined" && auth.currentUser) ? auth.currentUser : null;
            const userName = (u && u.displayName) ? u.displayName : (document.getElementById('lblUserName')?.innerText || "Cliente");
            const userEmail = (u && u.email) ? u.email : "Sin email";
            const mailAddr = globalSoporteMail || "soporte@dosimat.com";

            const subject = encodeURIComponent(`Solicitud de Reposición de Cloro - ${userName} (${userEmail}) - Dosimat ${mac}`);
            const body = encodeURIComponent(`Hola equipo de Dosimat,\n\nQuisiera solicitar la reposición de ${cant} bidón(es) de 27 Litros (${litros} Litros en total) para mi equipo Dosimat.\n\nDatos del Cliente y Equipo:\n- Nombre: ${userName}\n- Email: ${userEmail}\n- Identificador (MAC): ${mac}\n- Nivel actual estimado: ${nivel.litrosRestantes.toFixed(1)} Litros (${nivel.litrosPorBidon.toFixed(1)} L/bidón)\n\nMuchas gracias.\nSaludos cordiales,\n${userName}`);
            window.location.href = `mailto:${mailAddr}?subject=${subject}&body=${body}`;
        };
    }

    if (btnSolPortal) {
        btnSolPortal.onclick = () => {
            window.open("https://dosimat-pro.netlify.app", "_blank");
        };
    }

    renderBidonUI();
}

// =========================================================================
// === MÓDULO DE INTEGRACIÓN CON DOSIMAT PRO (SISTEMA DE REPOSICIÓN) ===
// =========================================================================

let proClientState = {
    isLinked: false,
    clientDoc: null,
    searchedEmail: "",
    upcomingDelivery: null,
    openOrders: [],
    transactions: [],
    deliveryLocked: false,
    staffReviewNotices: [],
    customEmail: localStorage.getItem("dosimat_pro_email") || ""
};

async function ensureProAuth() {
    if (!proAuth) return;
    if (!proAuth.currentUser) {
        try {
            await signInAnonymously(proAuth);
        } catch (e) {
            console.warn("proAuth signInAnonymously aviso/error:", e);
        }
    }
}

let proUnsubs = {
    orders: null,
    sheetsClient: null,
    sheetsGlobal: null,
    client: null,
    tx: null
};

let cachedClientSheetsDocs = [];
let cachedGlobalSheetsDocs = [];

function extractChlorineFromTx(tx) {
    if (!tx) return 0;
    
    // 1. Si vino directo en campo cloro / cantBidones
    if (tx.cloro !== undefined && tx.cloro !== null && !isNaN(Number(tx.cloro))) {
        const val = Number(tx.cloro);
        if (val > 0) return val;
    }
    if (tx.chlorine !== undefined && tx.chlorine !== null && !isNaN(Number(tx.chlorine))) {
        const val = Number(tx.chlorine);
        if (val > 0) return val;
    }
    if (tx.cantBidones !== undefined && tx.cantBidones !== null && !isNaN(Number(tx.cantBidones))) {
        const val = Number(tx.cantBidones);
        if (val > 0) return val;
    }

    // 2. Si vino en tx.items
    if (Array.isArray(tx.items) && tx.items.length > 0) {
        let totalCloro = 0;
        for (const it of tx.items) {
            const name = (it.name || it.description || it.title || "").toLowerCase();
            const qty = Number(it.qty ?? it.quantity ?? it.cant ?? it.count ?? 1);
            if (name.includes("cloro") || (!name.includes("ácido") && !name.includes("acido"))) {
                totalCloro += qty;
            }
        }
        if (totalCloro > 0) return totalCloro;
    }

    // 3. Si vino en la descripción
    const desc = (tx.description || "").toLowerCase();
    const match = desc.match(/(\d+)\s*(?:bidon|bidón|b\.|u\.|cloro)/i);
    if (match && match[1]) {
        return Number(match[1]);
    }

    return 0;
}

function updateUpcomingDeliveryAndRefill(clientId) {
    const clientSheets = (cachedClientSheetsDocs || []).map(d => ({ id: d.id, ...(typeof d.data === 'function' ? d.data() : d) }));
    const globalSheets = (cachedGlobalSheetsDocs || []).map(d => ({ id: d.id, ...(typeof d.data === 'function' ? d.data() : d) }));

    const todayStr = new Date().toISOString().split('T')[0];

    // A. Buscar si hay entregas realizadas y confirmadas para este cliente
    const deliveredSheets = clientSheets.filter(s => {
        const it = s.items?.find(i => i.clientId === clientId);
        return it && (it.isDelivered === true || it.processed === true);
    }).sort((a, b) => new Date(b.date + 'T12:00:00').getTime() - new Date(a.date + 'T12:00:00').getTime());

    if (deliveredSheets.length > 0) {
        const dSheet = deliveredSheets[0];
        const dItem = dSheet.items.find(i => i.clientId === clientId);
        const hasRealChlorine = dItem.realChlorine !== undefined && dItem.realChlorine !== null && dItem.realChlorine !== "";
        const hasRealAcid = dItem.realAcid !== undefined && dItem.realAcid !== null && dItem.realAcid !== "";
        proClientState.deliverySheetItem = {
            sheetId: dSheet.id,
            sheetDate: dSheet.date,
            isDelivered: true,
            realChlorine: hasRealChlorine ? Number(dItem.realChlorine) : Number(dItem.plannedChlorine || 0),
            realAcid: hasRealAcid ? Number(dItem.realAcid) : Number(dItem.plannedAcid || 0)
        };
    } else {
        proClientState.deliverySheetItem = null;
    }

    // B. Buscar si el cliente tiene una entrega asignada PENDIENTE (no entregada todavía)
    const pendingClientSheets = clientSheets.filter(s => {
        const it = s.items?.find(i => i.clientId === clientId);
        if (!it) return false;
        if (s.status === 'completed') return false;
        if (it.isDelivered === true) return false;
        return true;
    }).sort((a, b) => new Date(a.date + 'T12:00:00').getTime() - new Date(b.date + 'T12:00:00').getTime());

    if (pendingClientSheets.length > 0) {
        const nextSheet = pendingClientSheets[0];
        const item = nextSheet.items.find(i => i.clientId === clientId);
        proClientState.deliveryLocked = (nextSheet.status === 'active');
        proClientState.upcomingDelivery = {
            date: nextSheet.date,
            status: nextSheet.status,
            cloro: Number(item?.plannedChlorine || 0),
            acido: Number(item?.plannedAcid || 0)
        };
    } else {
        proClientState.deliveryLocked = false;

        // C. Si el cliente no está en una hoja específica pendiente, buscar la próxima hoja abierta / planificada de la zona
        const allOpenSheets = [...clientSheets, ...globalSheets].filter(s => {
            if (s.status !== 'planned' && s.status !== 'active') return false;
            const sDate = String(s.date || '').split('T')[0];
            return sDate >= todayStr;
        });

        const uniqueSheets = Array.from(new Map(allOpenSheets.map(s => [s.id, s])).values())
            .sort((a, b) => new Date(a.date + 'T12:00:00').getTime() - new Date(b.date + 'T12:00:00').getTime());

        if (uniqueSheets.length > 0) {
            const nextSheet = uniqueSheets[0];
            const item = nextSheet.items?.find(i => i.clientId === clientId);
            proClientState.upcomingDelivery = {
                date: nextSheet.date,
                status: nextSheet.status,
                cloro: Number(item?.plannedChlorine || 0),
                acido: Number(item?.plannedAcid || 0)
            };
        } else {
            proClientState.upcomingDelivery = null;
        }
    }
}

function setupProRealtimeListeners(clientId) {
    if (!proDb || !clientId) return;

    // 1. Listener de Pedidos Activos (client_requests)
    if (proUnsubs.orders) {
        try { proUnsubs.orders(); } catch(e){}
    }
    try {
        const qOrders = query(
            collection(proDb, "client_requests"),
            where("clientId", "==", clientId)
        );
        proUnsubs.orders = onSnapshot(qOrders, (snap) => {
            const allOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            proClientState.openOrders = allOrders
                .filter(o => o.status === 'pending' || o.status === 'scheduled' || o.status === 'active')
                .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
            renderDosimatProUI();
        }, (err) => {
            console.warn("onSnapshot client_requests aviso:", err);
            loadProClientOrders(clientId);
        });
    } catch (e) {
        console.warn("setup listener orders err:", e);
    }

    // 2. Listener de Hojas de Reparto del Cliente
    if (proUnsubs.sheetsClient) {
        try { proUnsubs.sheetsClient(); } catch(e){}
    }
    try {
        const qSheetsClient = query(
            collection(proDb, "route_sheets"),
            where("participantClientIds", "array-contains", clientId),
            where("status", "in", ["planned", "active", "completed"])
        );
        proUnsubs.sheetsClient = onSnapshot(qSheetsClient, (snap) => {
            cachedClientSheetsDocs = snap.docs;
            updateUpcomingDeliveryAndRefill(clientId);
            renderDosimatProUI();
            checkAndSyncProRefillToBidon();
        }, (err) => {
            console.warn("onSnapshot route_sheets client aviso:", err);
        });
    } catch (e) {
        console.warn("setup listener sheets client err:", e);
    }

    // 2b. Listener de Hojas de Reparto Globales Abiertas/Planificadas
    if (proUnsubs.sheetsGlobal) {
        try { proUnsubs.sheetsGlobal(); } catch(e){}
    }
    try {
        const qSheetsGlobal = query(
            collection(proDb, "route_sheets"),
            where("status", "in", ["planned", "active"])
        );
        proUnsubs.sheetsGlobal = onSnapshot(qSheetsGlobal, (snap) => {
            cachedGlobalSheetsDocs = snap.docs;
            updateUpcomingDeliveryAndRefill(clientId);
            renderDosimatProUI();
        }, (err) => {
            console.warn("onSnapshot route_sheets global aviso:", err);
        });
    } catch (e) {
        console.warn("setup listener sheets global err:", e);
    }

    // 3. Listener de Transacciones (transactions)
    if (proUnsubs.tx) {
        try { proUnsubs.tx(); } catch(e){}
    }
    try {
        const qTx = query(
            collection(proDb, "transactions"),
            where("clientId", "==", clientId)
        );
        proUnsubs.tx = onSnapshot(qTx, (snap) => {
            proClientState.transactions = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => {
                return new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
            });
            renderDosimatProUI();
            checkAndSyncProRefillToBidon();
        }, (err) => {
            console.warn("onSnapshot transactions aviso:", err);
        });
    } catch (e) {
        console.warn("setup listener tx err:", e);
    }
}

function checkAndSyncProRefillToBidon() {
    if (!proClientState.isLinked || !proClientState.clientDoc) return;

    let txDelivery = null;
    let sheetDelivery = null;

    // A. Buscar en transacciones de tipo refill / Reposición (la más reciente)
    if (proClientState.transactions && proClientState.transactions.length > 0) {
        const refillTx = proClientState.transactions.find(t => t.type === 'refill' || t.type === 'Reposición');
        if (refillTx && refillTx.date) {
            const dateOnly = String(refillTx.date).split('T')[0];
            txDelivery = {
                id: refillTx.id || `tx_${dateOnly}`,
                date: dateOnly,
                cloro: extractChlorineFromTx(refillTx),
                source: "transacción"
            };
        }
    }

    // B. Buscar en hoja de ruta si hay un item marcado como entregado (isDelivered: true)
    if (proClientState.deliverySheetItem && proClientState.deliverySheetItem.isDelivered) {
        const item = proClientState.deliverySheetItem;
        const dateOnly = String(item.sheetDate || '').split('T')[0];
        if (dateOnly) {
            sheetDelivery = {
                id: `sheet_${item.sheetId}_${dateOnly}`,
                date: dateOnly,
                cloro: Number(item.realChlorine || 0),
                source: "hoja de ruta"
            };
        }
    }

    // C. Seleccionar la entrega más reciente entre transacción y hoja de ruta
    let latestDelivery = null;
    if (txDelivery && sheetDelivery) {
        if (sheetDelivery.date > txDelivery.date) {
            latestDelivery = sheetDelivery;
        } else if (txDelivery.date > sheetDelivery.date) {
            latestDelivery = txDelivery;
        } else {
            latestDelivery = {
                id: txDelivery.id,
                date: txDelivery.date,
                cloro: sheetDelivery.cloro > 0 ? sheetDelivery.cloro : txDelivery.cloro,
                source: "transacción/hoja"
            };
        }
    } else {
        latestDelivery = txDelivery || sheetDelivery;
    }

    if (!latestDelivery || !latestDelivery.date) return;
    if (!latestDelivery.cloro || latestDelivery.cloro <= 0) return;

    const currentRecargaDate = bidonConfig.fechaRecarga || "2000-01-01";
    const currentSig = `${latestDelivery.id}_${latestDelivery.cloro}_${latestDelivery.date}`;
    const sigKey = currentMac ? `dosimat_last_applied_pro_delivery_sig_${currentMac}` : "dosimat_last_applied_pro_delivery_sig";
    const lastAppliedSig = localStorage.getItem(sigKey) || "";

    const isNewerOrEqualDate = new Date(latestDelivery.date + 'T12:00:00') >= new Date(currentRecargaDate + 'T12:00:00');
    const isDifferentSig = lastAppliedSig !== currentSig;

    if (isNewerOrEqualDate && isDifferentSig) {
        console.log(`[Auto-Refill] Aplicando reposición automática (${latestDelivery.source}): ${latestDelivery.cloro} bidón(es) del ${latestDelivery.date}`);

        localStorage.setItem(sigKey, currentSig);
        const res = aplicarRecargaCloro(latestDelivery.cloro, latestDelivery.date, latestDelivery.id, "Reposición Programada");

        const fechaFmt = formatProDate(latestDelivery.date);
        showToast(`🚚 ¡Reposición detectada! Se registraron +${res.litrosAgregados.toFixed(1)} L (${latestDelivery.cloro} bidones) del día ${fechaFmt}. Nivel: ${res.nuevosLitrosRestantes.toFixed(1)} / ${res.capTotal.toFixed(0)} L.`);
    }
}

async function syncDosimatProClient() {
    if (!proDb) return;

    await ensureProAuth();

    // 1. Obtener ID de cliente guardado ESPECÍFICAMENTE para este equipo (currentMac)
    let storedClientId = "";
    let storedEmail = "";

    if (currentMac) {
        storedClientId = localStorage.getItem("dosimat_pro_client_id_" + currentMac) || "";
        storedEmail = localStorage.getItem("dosimat_pro_email_" + currentMac) || "";

        // Si no está en localStorage, consultar Firestore en el doc del equipo
        if (!storedClientId && typeof db !== "undefined" && db) {
            try {
                const eqSnap = await getDoc(doc(db, "equipos", currentMac));
                if (eqSnap && eqSnap.exists()) {
                    const eqData = eqSnap.data();
                    if (eqData.pro_client_id) {
                        storedClientId = eqData.pro_client_id;
                        localStorage.setItem("dosimat_pro_client_id_" + currentMac, storedClientId);
                    }
                    if (eqData.pro_client_mail) {
                        storedEmail = eqData.pro_client_mail;
                        localStorage.setItem("dosimat_pro_email_" + currentMac, storedEmail);
                    }
                }
            } catch(e) {}
        }
    }

    const emailToSearch = (storedEmail || (currentMac ? "" : (proClientState.customEmail || "")) ).trim().toLowerCase();
    proClientState.searchedEmail = emailToSearch;

    try {
        let matchedDoc = null;
        const allClientsSnap = await getDocs(collection(proDb, "clients"));

        // 1. Si tenemos un clientId guardado para ESTE equipo, buscarlo en la colección
        if (storedClientId) {
            matchedDoc = allClientsSnap.docs.find(d => d.id === storedClientId);
        }

        // 2. Si no encontramos por ID pero hay un email explícito para ESTE equipo
        if (!matchedDoc && emailToSearch) {
            for (const docSnap of allClientsSnap.docs) {
                const data = docSnap.data();
                if (!data.mail) continue;
                const emails = data.mail.split(/[;, ]+/).map(e => e.trim().toLowerCase()).filter(Boolean);
                if (emails.includes(emailToSearch)) {
                    matchedDoc = docSnap;
                    break;
                }
            }
        }

        if (matchedDoc) {
            const clientData = matchedDoc.data();
            proClientState.isLinked = true;
            proClientState.clientId = matchedDoc.id;
            proClientState.clientDoc = { id: matchedDoc.id, ...clientData };
            
            if (currentMac) {
                localStorage.setItem("dosimat_pro_client_id_" + currentMac, matchedDoc.id);
                if (clientData.mail) {
                    localStorage.setItem("dosimat_pro_email_" + currentMac, clientData.mail);
                }
            }

            // Sincronizar automáticamente la cantidad de bidones de la ficha oficial
            const cantPro = clientData?.equipoInstalado?.cantBidones;
            if (cantPro && Number(cantPro) > 0 && bidonConfig.totalBidones !== Number(cantPro)) {
                console.log(`[Dosimat Pro] Sincronizando capacidad de bidones con ficha oficial: ${cantPro} bidones`);
                bidonConfig.totalBidones = Number(cantPro);
                saveBidonConfigCloud();
                renderBidonUI();
            }

            // Sincronizar doc en /users/${uid} para asegurar permisos en Firestore rules
            if (proAuth?.currentUser && matchedDoc.id) {
                try {
                    await setDoc(doc(proDb, 'users', proAuth.currentUser.uid), {
                        clientId: matchedDoc.id,
                        role: 'Client',
                        email: emailToSearch || clientData.mail || '',
                        updatedAt: new Date().toISOString()
                    }, { merge: true });
                } catch (userErr) {
                    console.warn("Aviso setDoc users Pro:", userErr);
                }
            }

            // Cargar datos del portal
            await loadProDeliverySheet(matchedDoc.id);
            await loadProClientOrders(matchedDoc.id);
            await loadProTransactions(matchedDoc.id);
            setupProRealtimeListeners(matchedDoc.id);
            checkAndSyncProRefillToBidon();
        } else {
            // Este equipo NO está vinculado a ningún cliente
            proClientState.isLinked = false;
            proClientState.clientDoc = null;
            proClientState.clientId = null;
            proClientState.upcomingDelivery = null;
            proClientState.deliverySheetItem = null;
            proClientState.openOrders = [];
            proClientState.transactions = [];
            proClientState.deliveryLocked = false;
        }
    } catch (err) {
        console.error("Error sincronizando cliente con DosimatPro:", err);
    }

    renderDosimatProUI();
}

async function loadProDeliverySheet(clientId) {
    if (!proDb || !clientId) return;
    try {
        await ensureProAuth();
        const qSheetsClient = query(
            collection(proDb, "route_sheets"),
            where("participantClientIds", "array-contains", clientId),
            where("status", "in", ["planned", "active", "completed"])
        );
        const snapClient = await getDocs(qSheetsClient);
        cachedClientSheetsDocs = snapClient.docs;

        const qSheetsGlobal = query(
            collection(proDb, "route_sheets"),
            where("status", "in", ["planned", "active"])
        );
        const snapGlobal = await getDocs(qSheetsGlobal);
        cachedGlobalSheetsDocs = snapGlobal.docs;

        updateUpcomingDeliveryAndRefill(clientId);
    } catch (err) {
        console.error("Error cargando hojas de ruta de DosimatPro:", err);
        proClientState.upcomingDelivery = null;
        proClientState.deliveryLocked = false;
    }
}

async function loadProClientOrders(clientId) {
    if (!proDb || !clientId) return;
    try {
        await ensureProAuth();
        const qOrders = query(
            collection(proDb, "client_requests"),
            where("clientId", "==", clientId)
        );
        const snap = await getDocs(qOrders);
        const allOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        
        proClientState.openOrders = allOrders
            .filter(o => o.status === 'pending' || o.status === 'scheduled' || o.status === 'active')
            .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
    } catch (err) {
        console.error("Error cargando pedidos de DosimatPro:", err);
        proClientState.openOrders = [];
    }
}

async function loadProTransactions(clientId) {
    if (!proDb || !clientId) return;
    try {
        await ensureProAuth();
        const qTx = query(
            collection(proDb, "transactions"),
            where("clientId", "==", clientId)
        );
        const snap = await getDocs(qTx);
        proClientState.transactions = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => {
            return new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
        });
        checkAndSyncProRefillToBidon();
    } catch (err) {
        console.error("Error cargando transacciones de DosimatPro:", err);
        proClientState.transactions = [];
    }
}

const proTxTypeMap = {
    sale: { label: "Venta de Producto", icon: "shopping_cart", color: "#2563eb" },
    refill: { label: "Reposición de Bidones", icon: "water_drop", color: "#0284c7" },
    "Reposición": { label: "Reposición de Bidones", icon: "water_drop", color: "#0284c7" },
    service: { label: "Servicio Técnico", icon: "build", color: "#7c3aed" },
    cobro: { label: "Pago Realizado", icon: "check_circle", color: "#10b981" },
    adjustment: { label: "Ajuste de Saldo", icon: "tune", color: "#64748b" }
};

function formatProDate(isoDateStr) {
    if (!isoDateStr) return "--";
    try {
        const parts = isoDateStr.split("-");
        if (parts.length === 3) {
            const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
            const options = { weekday: 'long', day: 'numeric', month: 'long' };
            const formatted = d.toLocaleDateString('es-AR', options);
            return formatted.charAt(0).toUpperCase() + formatted.slice(1);
        }
    } catch (e) {}
    return isoDateStr;
}

function renderDosimatProUI() {
    // 0. Banner de Aviso para Equipos No Vinculados
    const bannerUnlinked = document.getElementById('bannerUnlinkedRepoPro');
    if (bannerUnlinked) {
        const isIgnored = localStorage.getItem("dosimat_ignorar_banner_repo_" + (currentMac || 'global')) === 'true';
        if (!proClientState.isLinked && !isIgnored) {
            bannerUnlinked.style.display = 'block';
        } else {
            bannerUnlinked.style.display = 'none';
        }
    }

    // 1. Banner en el Dashboard
    const bannerReparto = document.getElementById('bannerProReparto');
    const lblRepartoTit = document.getElementById('lblProRepartoTitulo');
    const lblRepartoDet = document.getElementById('lblProRepartoDetalle');
    const badgeReparto = document.getElementById('badgeProRepartoEstado');

    if (proClientState.isLinked && proClientState.upcomingDelivery) {
        if (bannerReparto) bannerReparto.style.display = 'block';
        const d = proClientState.upcomingDelivery;
        const fechaTxt = formatProDate(d.date);

        if (lblRepartoTit) {
            lblRepartoTit.innerText = d.status === "active" ? "🚚 ¡Reparto en Camino Hoy!" : `Próximo Reparto: ${fechaTxt}`;
        }
        if (lblRepartoDet) {
            if (d.cloro > 0 || d.acido > 0) {
                lblRepartoDet.innerText = `Planificado: ${d.cloro > 0 ? d.cloro + ' Cloro ' : ''}${d.acido > 0 ? d.acido + ' Ácido' : ''}`;
            } else {
                lblRepartoDet.innerText = "Fecha programada en el cronograma de entregas";
            }
        }
        if (badgeReparto) {
            badgeReparto.innerText = d.status === "active" ? "En Reparto" : "Planificado";
            badgeReparto.style.background = d.status === "active" ? "#dcfce7" : "#e0f2fe";
            badgeReparto.style.color = d.status === "active" ? "#16a34a" : "#0284c7";
        }
    } else {
        if (bannerReparto) bannerReparto.style.display = 'none';
    }

    // 2. Pantalla Exclusiva: Tab Portal de Clientes
    const notLinkedView = document.getElementById('proPortalNotLinked');
    const notClientView = document.getElementById('proPortalNotAClient');
    const linkedView = document.getElementById('proPortalLinked');

    if (proClientState.isLinked && proClientState.clientDoc) {
        // Estado 3: Vinculado y Activo como Cliente de Reposición (¡Se muestra siempre que esté vinculado!)
        if (notLinkedView) notLinkedView.style.display = 'none';
        if (notClientView) notClientView.style.display = 'none';
        if (linkedView) linkedView.style.display = 'block';

        const c = proClientState.clientDoc;
        const lblNom = document.getElementById('lblProTabNombre');
        const lblDir = document.getElementById('lblProTabDireccion');
        const lblLinkedEmail = document.getElementById('lblProTabLinkedEmail');
        const lblSaldoARS = document.getElementById('lblProTabSaldoARS');
        const lblSubSaldoARS = document.getElementById('lblProTabSubSaldoARS');
        const cardSaldoARS = document.getElementById('cardProSaldoARS');
        const lblSaldoUSD = document.getElementById('lblProTabSaldoUSD');
        const lblSubSaldoUSD = document.getElementById('lblProTabSubSaldoUSD');
        const cardSaldoUSD = document.getElementById('cardProSaldoUSD');

        if (lblNom) lblNom.innerText = `¡Hola, ${c.nombre || 'Cliente'}!`;
        if (lblDir) lblDir.innerText = `${c.apellido || ''} ${c.nombre || ''} • ${c.direccion || c.localidad || 'Sin dirección'}`.trim();
        if (lblLinkedEmail) lblLinkedEmail.innerText = c.mail || proClientState.searchedEmail || (c.cuit_dni ? 'CUIT/DNI: ' + c.cuit_dni : 'Vinculado por Ficha Oficial');
        
        // Saldos
        const saldoARS = Number(c.saldoActual ?? c.saldo ?? 0);
        const saldoUSD = Number(c.saldoUSD ?? 0);

        if (lblSaldoARS) {
            lblSaldoARS.innerText = `$ ${Math.abs(saldoARS).toLocaleString('es-AR')}`;
            lblSaldoARS.style.color = saldoARS < 0 ? '#e11d48' : '#10b981';
        }
        if (lblSubSaldoARS) {
            lblSubSaldoARS.innerText = saldoARS < 0 ? 'Saldo Pendiente' : 'Saldo a Favor';
            lblSubSaldoARS.style.color = saldoARS < 0 ? '#e11d48' : '#10b981';
        }
        if (cardSaldoARS) {
            cardSaldoARS.style.borderLeftColor = saldoARS < 0 ? '#e11d48' : '#10b981';
        }

        if (lblSaldoUSD) {
            lblSaldoUSD.innerText = `u$s ${Math.abs(saldoUSD).toLocaleString('es-AR')}`;
            lblSaldoUSD.style.color = saldoUSD < 0 ? '#e11d48' : '#10b981';
        }
        if (lblSubSaldoUSD) {
            lblSubSaldoUSD.innerText = saldoUSD < 0 ? 'Saldo Pendiente' : 'Saldo a Favor';
            lblSubSaldoUSD.style.color = saldoUSD < 0 ? '#e11d48' : '#10b981';
        }
        if (cardSaldoUSD) {
            cardSaldoUSD.style.borderLeftColor = saldoUSD < 0 ? '#e11d48' : '#10b981';
        }

        // Alerta de Delivery Locked
        const bannerLocked = document.getElementById('proTabBannerDeliveryLocked');
        if (bannerLocked) {
            bannerLocked.style.display = proClientState.deliveryLocked ? 'block' : 'none';
        }

        // Próxima entrega en el portal
        const lblFechaPortal = document.getElementById('lblProTabEntregaFecha');
        const lblDetallePortal = document.getElementById('lblProTabEntregaDetalle');
        const badgePortal = document.getElementById('badgeProTabEntregaEstado');
        const cardEntrega = document.getElementById('cardProTabProximaEntrega');

        if (proClientState.upcomingDelivery) {
            const d = proClientState.upcomingDelivery;
            if (cardEntrega) cardEntrega.style.display = 'block';
            if (lblFechaPortal) lblFechaPortal.innerText = formatProDate(d.date);
            if (lblDetallePortal) {
                lblDetallePortal.innerText = (d.cloro > 0 || d.acido > 0)
                    ? `Entrega asignada en planilla: ${d.cloro} Bidón(es) de Cloro${d.acido > 0 ? ', ' + d.acido + ' de Ácido' : ''}`
                    : 'Fecha planificada en el cronograma de repartos de la zona';
            }
            if (badgePortal) {
                badgePortal.innerText = d.status === "active" ? "En Reparto" : "Planificado";
                badgePortal.style.background = d.status === "active" ? "#dcfce7" : "#e0f2fe";
                badgePortal.style.color = d.status === "active" ? "#16a34a" : "#0284c7";
            }
        } else {
            if (lblFechaPortal) lblFechaPortal.innerText = "Sin repartos programados";
            if (lblDetallePortal) lblDetallePortal.innerText = "Podés hacer un pedido para que sea incluido en la próxima hoja de ruta.";
            if (badgePortal) {
                badgePortal.innerText = "Pendiente";
                badgePortal.style.background = "#f1f5f9";
                badgePortal.style.color = "#64748b";
            }
        }

        // Mis Pedidos Activos
        const listPedidos = document.getElementById('proTabPedidosList');
        const lblCount = document.getElementById('lblProTabPedidosCount');
        if (lblCount) lblCount.innerText = `${proClientState.openOrders.length} pedido(s)`;

        if (listPedidos) {
            if (proClientState.openOrders.length === 0) {
                listPedidos.innerHTML = `<div style="font-size: 0.82rem; color: var(--text-muted); font-style: italic; padding: 0.5rem 0;">No tenés pedidos pendientes en este momento.</div>`;
            } else {
                listPedidos.innerHTML = proClientState.openOrders.map(p => {
                    const cantTxt = `${p.cloro > 0 ? p.cloro + ' Bidón(es) de Cloro' : ''}${p.cloro > 0 && p.acido > 0 ? ' · ' : ''}${p.acido > 0 ? p.acido + ' Bidón(es) de Ácido' : ''}`;
                    const statusClass = p.status === 'scheduled' ? 'scheduled' : (p.status === 'active' ? 'active' : 'pending');
                    let statusTxt = 'Pendiente de programar';
                    if (p.status === 'scheduled') statusTxt = 'En planilla de ruta';
                    if (p.status === 'active') statusTxt = 'En camino con chofer';
                    
                    return `
                        <div class="pro-pedido-item" style="padding: 0.75rem 0.9rem; border: 1px solid var(--card-border); border-radius: 8px; background: var(--bg-color); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.6rem;">
                            <div class="pro-pedido-info" style="flex: 1; min-width: 180px;">
                                <div style="display: flex; align-items: center; gap: 0.4rem; margin-bottom: 2px;">
                                    <span class="pro-badge ${statusClass}" style="font-size: 0.72rem; padding: 2px 8px; border-radius: 20px; font-weight: 800; background: ${p.status === 'scheduled' ? '#e0f2fe' : (p.status === 'active' ? '#dcfce7' : '#fef3c7')}; color: ${p.status === 'scheduled' ? '#0284c7' : (p.status === 'active' ? '#16a34a' : '#b45309')};">${statusTxt}</span>
                                    <span style="font-size: 0.7rem; color: var(--text-muted);">${formatProDate(p.date ? p.date.split('T')[0] : '')}</span>
                                </div>
                                <div class="pro-pedido-title" style="font-size: 0.92rem; font-weight: 800; color: var(--text-color);">${cantTxt || 'Pedido'}</div>
                                ${p.notes ? `<div class="pro-pedido-sub" style="font-style: italic; margin-top: 2px; font-size: 0.78rem; color: var(--text-muted);">"${p.notes}"</div>` : ''}
                            </div>
                            ${!proClientState.deliveryLocked && p.status !== 'active' ? `
                                <div style="display: flex; align-items: center; gap: 0.4rem;">
                                    <button class="btn outline" onclick="abrirModalEditarPedidoPro('${p.id}')" style="width: auto; padding: 0.35rem 0.65rem; font-size: 0.75rem; display: flex; align-items: center; gap: 0.3rem; border-color: var(--card-border);">
                                        <span class="material-symbols-outlined" style="font-size: 1rem; color: var(--accent);">edit</span>
                                        <span>Editar</span>
                                    </button>
                                    <button class="btn outline" onclick="abrirModalConfirmAnularPro('${p.id}')" style="width: auto; padding: 0.35rem 0.65rem; font-size: 0.75rem; display: flex; align-items: center; gap: 0.3rem; border-color: #fecdd3; color: #e11d48;">
                                        <span class="material-symbols-outlined" style="font-size: 1rem; color: #e11d48;">delete</span>
                                        <span>Anular</span>
                                    </button>
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('');
            }
        }

        // Historial de Operaciones
        const listTx = document.getElementById('proTabTxList');
        if (listTx) {
            if (proClientState.transactions.length === 0) {
                listTx.innerHTML = `<div style="font-size: 0.82rem; color: var(--text-muted); font-style: italic; padding: 0.6rem 0; text-align: center;">No hay movimientos registrados todavía.</div>`;
            } else {
                listTx.innerHTML = proClientState.transactions.map(tx => {
                    const info = proTxTypeMap[tx.type] || { label: tx.description || tx.type || "Operación", icon: "receipt", color: "#64748b" };
                    const isPayment = tx.type === 'cobro';
                    const dateRaw = tx.date || "";
                    let dateFormatted = "--";
                    try {
                        const dObj = new Date(dateRaw.includes('T') ? dateRaw : dateRaw + 'T12:00:00');
                        dateFormatted = dObj.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
                    } catch(e){}
                    const currSym = tx.currency === 'USD' ? 'u$s ' : '$ ';
                    const amountVal = Math.abs(Number(tx.amount || 0)).toLocaleString('es-AR');

                    return `
                        <div style="display: flex; align-items: center; justify-content: space-between; background: var(--bg-color); border: 1px solid var(--card-border); border-radius: 8px; padding: 0.65rem 0.85rem;">
                            <div style="display: flex; align-items: center; gap: 0.65rem;">
                                <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(2, 132, 199, 0.1); color: ${info.color}; display: flex; align-items: center; justify-content: center;">
                                    <span class="material-symbols-outlined" style="font-size: 1.2rem;">${info.icon}</span>
                                </div>
                                <div>
                                    <div style="font-weight: 700; font-size: 0.82rem; color: var(--text-color);">${info.label}</div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted);">${dateFormatted}</div>
                                </div>
                            </div>
                            <div style="text-align: right;">
                                <div style="font-weight: 900; font-size: 0.95rem; color: ${isPayment ? '#10b981' : 'var(--text-color)'};">
                                    ${isPayment ? '+' : ''}${currSym}${amountVal}
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        // Boton directo en modal de reposición
        const btnSolSistemaPro = document.getElementById('btnSolSistemaPro');
        if (btnSolSistemaPro) {
            btnSolSistemaPro.style.display = 'flex';
        }
    } else {
        // No está vinculado a una ficha de cliente oficial
        if (notLinkedView && notClientView && linkedView) {
            linkedView.style.display = 'none';
            if (proClientState.searchedEmail) {
                notLinkedView.style.display = 'none';
                notClientView.style.display = 'block';
                const lblNotClientEmail = document.getElementById('lblProNotAClientEmail');
                if (lblNotClientEmail) lblNotClientEmail.innerText = proClientState.searchedEmail;
            } else {
                notLinkedView.style.display = 'block';
                notClientView.style.display = 'none';
            }
        }
        const btnSolSistemaPro = document.getElementById('btnSolSistemaPro');
        if (btnSolSistemaPro) btnSolSistemaPro.style.display = 'none';
    }
}

async function enviarNuevoPedidoPro(cloro, acido, notas) {
    if (!proDb || !proClientState.clientDoc) {
        showToast("Error: No estás vinculado a una cuenta de reposición.");
        return false;
    }

    if (cloro <= 0 && acido <= 0) {
        showToast("Indicá al menos 1 bidón de cloro o ácido.");
        return false;
    }

    try {
        await ensureProAuth();
        const c = proClientState.clientDoc;
        await addDoc(collection(proDb, "client_requests"), {
            clientId: c.id,
            clientName: `${c.apellido || ''}, ${c.nombre || ''}`.trim() || 'Cliente Dosimat',
            date: new Date().toISOString(),
            cloro: Number(cloro),
            acido: Number(acido),
            notes: notas || "",
            status: "pending"
        });

        showToast("¡Pedido enviado con éxito al Sistema de Reposición!");
        await syncDosimatProClient();
        return true;
    } catch (e) {
        console.error("Error enviando pedido a DosimatPro:", e);
        showToast("Error al enviar pedido. Intenta por WhatsApp.");
        return false;
    }
}

async function callProOrdersApi(method, options) {
    if (!proAuth?.currentUser) throw new Error("Sesión no iniciada en el portal.");
    const token = await proAuth.currentUser.getIdToken();
    const queryStr = method === 'DELETE' ? `?requestId=${encodeURIComponent(options.requestId || '')}` : '';
    
    // Intentar primero por el proxy de Firebase Hosting (/api/portal/orders) y luego directamente por Cloud Function
    const urls = [
        `/api/portal/orders${queryStr}`,
        `https://us-central1-dosimat-iot-v2.cloudfunctions.net/proxyProOrders${queryStr}`
    ];

    let lastError = null;
    for (const url of urls) {
        try {
            const res = await fetch(url, {
                method,
                headers: {
                    'Authorization': `Bearer ${token}`,
                    ...(method === 'PATCH' ? { 'Content-Type': 'application/json' } : {})
                },
                ...(method === 'PATCH' ? { body: JSON.stringify(options) } : {})
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                return data;
            } else {
                lastError = new Error(data.error || "No se pudo procesar el pedido.");
            }
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError || new Error("Error de conexión.");
}

async function guardarEdicionPedidoPro(requestId, cloro, acido, notas) {
    if (!requestId) return false;
    if (cloro <= 0 && acido <= 0) {
        showToast("Indicá al menos 1 bidón de cloro o ácido.");
        return false;
    }

    try {
        await ensureProAuth();
        const res = await callProOrdersApi('PATCH', {
            requestId,
            cloro: Number(cloro),
            acido: Number(acido),
            notes: String(notas || '')
        });

        showToast(res.message || "Pedido actualizado correctamente.");
        await syncDosimatProClient();
        return true;
    } catch (e) {
        console.error("Error actualizando pedido:", e);
        showToast(e.message || "No se pudo actualizar el pedido.");
        return false;
    }
}

async function cancelarPedidoPro(requestId) {
    if (!requestId) return;
    try {
        await ensureProAuth();
        const res = await callProOrdersApi('DELETE', { requestId });
        showToast(res.message || "Pedido anulado correctamente.");
        await syncDosimatProClient();
    } catch (e) {
        console.error("Error cancelando pedido:", e);
        showToast(e.message || "No se pudo anular el pedido.");
    }
}

window.abrirModalEditarPedidoPro = function(requestId) {
    const p = proClientState.openOrders.find(o => o.id === requestId);
    if (!p) return;
    const modal = document.getElementById('modalEditarPedidoPro');
    const inpId = document.getElementById('inpEditProRequestId');
    const inpC = document.getElementById('inpEditProCloro');
    const inpA = document.getElementById('inpEditProAcido');
    const inpN = document.getElementById('inpEditProNotas');

    if (inpId) inpId.value = p.id;
    if (inpC) inpC.value = p.cloro || 0;
    if (inpA) inpA.value = p.acido || 0;
    if (inpN) inpN.value = p.notes || "";
    if (modal) modal.style.display = 'flex';
};

window.abrirModalConfirmAnularPro = function(requestId) {
    const modal = document.getElementById('modalConfirmAnularPedidoPro');
    const inpId = document.getElementById('inpCancelProRequestId');
    if (inpId) inpId.value = requestId;
    if (modal) modal.style.display = 'flex';
};

function initDosimatProModule() {
    // 1. Click en Banner del Dashboard -> Navegar al Portal
    const bannerReparto = document.getElementById('bannerProReparto');
    if (bannerReparto) {
        bannerReparto.style.cursor = 'pointer';
        bannerReparto.onclick = () => {
            const navPortal = document.getElementById('navPortal') || document.querySelector('nav [data-target="portal"]');
            if (navPortal && typeof switchTab === "function") {
                switchTab(navPortal, 'portal');
            }
        };
    }

    // 2. Click en Botón "Solicitar Reposición" del Dashboard -> Navegar al Portal
    const btnSolDashboard = document.getElementById('btnOpenModalSolicitarCloro');
    if (btnSolDashboard) {
        btnSolDashboard.onclick = () => {
            const navPortal = document.getElementById('navPortal') || document.querySelector('nav [data-target="portal"]');
            if (navPortal && typeof switchTab === "function") {
                switchTab(navPortal, 'portal');
            }
        };
    }

    // 3. Login en Tab Portal (Estado No Conectado)
    const btnTabLogin = document.getElementById('btnProTabLogin');
    const inpTabEmail = document.getElementById('inpProTabEmail');
    const inpTabPassword = document.getElementById('inpProTabPassword');
    const lblTabError = document.getElementById('lblProTabLoginError');

    if (btnTabLogin && inpTabEmail) {
        btnTabLogin.onclick = async () => {
            const email = inpTabEmail.value.trim().toLowerCase();
            const password = inpTabPassword ? inpTabPassword.value.trim() : "";
            if (lblTabError) lblTabError.style.display = 'none';

            if (!email) {
                showToast("Ingresá tu correo electrónico de reposición.");
                return;
            }

            btnTabLogin.disabled = true;
            btnTabLogin.innerText = "Ingresando...";

            try {
                if (proAuth && password) {
                    await signInWithEmailAndPassword(proAuth, email, password);
                } else {
                    await ensureProAuth();
                }

                proClientState.customEmail = email;
                localStorage.setItem("dosimat_pro_email", email);
                await syncDosimatProClient();

                if (!proClientState.isLinked) {
                    showToast("Atención: Este correo no figura como cliente activo de reposición.");
                } else {
                    showToast("¡Bienvenido a tu Portal de Clientes!");
                }
            } catch (err) {
                console.error("Error conectando con Portal Pro:", err);
                if (lblTabError) {
                    let msg = "No se pudo conectar. Verificá tu correo y contraseña del Portal.";
                    if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
                        msg = "Contraseña incorrecta del Portal de Clientes.";
                    } else if (err.code === 'auth/user-not-found') {
                        msg = "No se encontró una cuenta registrada con este correo.";
                    }
                    lblTabError.innerText = msg;
                    lblTabError.style.display = 'block';
                }
            } finally {
                btnTabLogin.disabled = false;
                btnTabLogin.innerText = "Conectar con Portal de Clientes";
            }
        };
    }

    // 4. Vincular otro correo desde Estado No Cliente (proPortalNotAClient)
    const btnNotClientVincular = document.getElementById('btnProNotClientVincular');
    const inpNotClientEmail = document.getElementById('inpProNotClientEmail');
    const inpNotClientPassword = document.getElementById('inpProNotClientPassword');
    const lblNotClientError = document.getElementById('lblProNotClientError');

    if (btnNotClientVincular && inpNotClientEmail) {
        btnNotClientVincular.onclick = async () => {
            const email = inpNotClientEmail.value.trim().toLowerCase();
            const password = inpNotClientPassword ? inpNotClientPassword.value.trim() : "";
            if (lblNotClientError) lblNotClientError.style.display = 'none';

            if (!email) {
                showToast("Ingresá el correo electrónico de reposición.");
                return;
            }

            btnNotClientVincular.disabled = true;
            btnNotClientVincular.innerText = "Vinculando...";

            try {
                if (proAuth && password) {
                    await signInWithEmailAndPassword(proAuth, email, password);
                } else {
                    await ensureProAuth();
                }

                proClientState.customEmail = email;
                localStorage.setItem("dosimat_pro_email", email);
                await syncDosimatProClient();

                if (!proClientState.isLinked) {
                    if (lblNotClientError) {
                        lblNotClientError.innerText = `El correo ${email} tampoco figura registrado en el sistema de reposición.`;
                        lblNotClientError.style.display = 'block';
                    }
                } else {
                    showToast("¡Cuenta de Reposición vinculada con éxito!");
                }
            } catch (err) {
                console.error("Error vinculando cuenta en Pro:", err);
                if (lblNotClientError) {
                    let msg = "No se pudo conectar. Verificá tu correo y contraseña.";
                    if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
                        msg = "Contraseña incorrecta del Portal.";
                    }
                    lblNotClientError.innerText = msg;
                    lblNotClientError.style.display = 'block';
                }
            } finally {
                btnNotClientVincular.disabled = false;
                btnNotClientVincular.innerText = "Vincular Cuenta de Reposición";
            }
        };
    }

    // Botones de consulta de alta para nuevos clientes
    const btnNotClientWsp = document.getElementById('btnProNotClientWsp');
    const btnNotClientMail = document.getElementById('btnProNotClientMail');

    if (btnNotClientWsp) {
        btnNotClientWsp.onclick = () => {
            const email = proClientState.searchedEmail || "";
            const num = globalSoporteWsp || "5491153074195";
            const txt = `Hola! Quisiera consultar para darme de alta en el *Servicio de Reposición de Cloro a Domicilio* de Dosimat.\n\n📧 *Mi Email:* ${email}`;
            window.open(`https://wa.me/${num}?text=${encodeURIComponent(txt)}`, '_blank');
        };
    }

    if (btnNotClientMail) {
        btnNotClientMail.onclick = () => {
            const email = proClientState.searchedEmail || "";
            const mailAddr = globalSoporteMail || "soporte@dosimat.com";
            const sub = encodeURIComponent(`Consulta Alta Servicio de Reposición - ${email}`);
            const body = encodeURIComponent(`Hola equipo de Dosimat,\n\nQuisiera solicitar información para contratar el servicio de entrega y reposición periódica de bidones de cloro a domicilio.\n\nEmail de contacto: ${email}\n\nMuchas gracias.`);
            window.location.href = `mailto:${mailAddr}?subject=${sub}&body=${body}`;
        };
    }

    // 5. Logout y Cambiar Email en Tab Portal
    const btnTabLogout = document.getElementById('btnProTabLogout');
    const btnTabCambiarEmail = document.getElementById('btnProTabCambiarEmail');

    const cerrarSesionPro = async () => {
        if (proAuth) {
            try { await signOut(proAuth); } catch(e){}
        }
        proClientState.isLinked = false;
        proClientState.clientDoc = null;
        proClientState.upcomingDelivery = null;
        proClientState.openOrders = [];
        proClientState.transactions = [];
        proClientState.customEmail = "";
        proClientState.searchedEmail = "";
        localStorage.removeItem("dosimat_pro_email");
        renderDosimatProUI();
    };

    if (btnTabLogout) {
        btnTabLogout.onclick = async () => {
            await cerrarSesionPro();
            showToast("Sesión cerrada del portal.");
        };
    }

    if (btnTabCambiarEmail) {
        btnTabCambiarEmail.onclick = async () => {
            await cerrarSesionPro();
            showToast("Ingresá el nuevo correo de reposición.");
        };
    }

    // 6. Modal de Confirmación de Pedido (Estilo Dosimat Pro)
    const modalConfirmar = document.getElementById('modalConfirmarPedidoPro');
    const btnCloseModalConfirmar = document.getElementById('btnCloseModalConfirmarPro');
    const btnCancelConfirmar = document.getElementById('btnCancelConfirmOrderPro');
    const btnSendConfirmar = document.getElementById('btnSendConfirmOrderPro');

    const inpConfCloro = document.getElementById('inpConfirmOrderCloro');
    const inpConfAcido = document.getElementById('inpConfirmOrderAcido');
    const inpConfNotas = document.getElementById('inpConfirmOrderNotas');
    const badgeConfCloro = document.getElementById('badgeConfirmOrderCloro');
    const badgeConfAcido = document.getElementById('badgeConfirmOrderAcido');
    const lblConfResumen = document.getElementById('lblConfirmOrderResumen');

    const btnCloroMinus = document.getElementById('btnConfirmOrderCloroMinus');
    const btnCloroPlus = document.getElementById('btnConfirmOrderCloroPlus');
    const btnAcidoMinus = document.getElementById('btnConfirmOrderAcidoMinus');
    const btnAcidoPlus = document.getElementById('btnConfirmOrderAcidoPlus');

    const updateConfirmOrderPreview = () => {
        const c = Math.max(0, parseInt(inpConfCloro ? inpConfCloro.value : 0) || 0);
        const a = Math.max(0, parseInt(inpConfAcido ? inpConfAcido.value : 0) || 0);
        if (inpConfCloro) inpConfCloro.value = c;
        if (inpConfAcido) inpConfAcido.value = a;
        if (badgeConfCloro) badgeConfCloro.innerText = `${c} ${c === 1 ? 'bidón' : 'bidones'}`;
        if (badgeConfAcido) badgeConfAcido.innerText = `${a} ${a === 1 ? 'bidón' : 'bidones'}`;
        if (lblConfResumen) lblConfResumen.innerText = `${c} Cloro y ${a} Ácido`;
        if (btnSendConfirmar) {
            btnSendConfirmar.disabled = (c === 0 && a === 0);
        }
    };

    if (btnCloroMinus) btnCloroMinus.onclick = () => {
        if (inpConfCloro) {
            inpConfCloro.value = Math.max(0, (parseInt(inpConfCloro.value) || 0) - 1);
            updateConfirmOrderPreview();
        }
    };
    if (btnCloroPlus) btnCloroPlus.onclick = () => {
        if (inpConfCloro) {
            inpConfCloro.value = (parseInt(inpConfCloro.value) || 0) + 1;
            updateConfirmOrderPreview();
        }
    };
    if (btnAcidoMinus) btnAcidoMinus.onclick = () => {
        if (inpConfAcido) {
            inpConfAcido.value = Math.max(0, (parseInt(inpConfAcido.value) || 0) - 1);
            updateConfirmOrderPreview();
        }
    };
    if (btnAcidoPlus) btnAcidoPlus.onclick = () => {
        if (inpConfAcido) {
            inpConfAcido.value = (parseInt(inpConfAcido.value) || 0) + 1;
            updateConfirmOrderPreview();
        }
    };

    if (inpConfCloro) inpConfCloro.oninput = updateConfirmOrderPreview;
    if (inpConfAcido) inpConfAcido.oninput = updateConfirmOrderPreview;
    if (inpConfNotas) inpConfNotas.oninput = updateConfirmOrderPreview;

    const cerrarModalConfirmar = () => {
        if (modalConfirmar) modalConfirmar.style.display = 'none';
    };

    if (btnCloseModalConfirmar) btnCloseModalConfirmar.onclick = cerrarModalConfirmar;
    if (btnCancelConfirmar) btnCancelConfirmar.onclick = cerrarModalConfirmar;

    const abrirModalConfirmarPedido = (c = 1, a = 0, n = "") => {
        if (inpConfCloro) inpConfCloro.value = c;
        if (inpConfAcido) inpConfAcido.value = a;
        if (inpConfNotas) inpConfNotas.value = n;
        updateConfirmOrderPreview();
        if (modalConfirmar) modalConfirmar.style.display = 'flex';
    };

    if (btnSendConfirmar) {
        btnSendConfirmar.onclick = async () => {
            const c = Math.max(0, parseInt(inpConfCloro ? inpConfCloro.value : 0) || 0);
            const a = Math.max(0, parseInt(inpConfAcido ? inpConfAcido.value : 0) || 0);
            const n = inpConfNotas ? inpConfNotas.value.trim() : "";

            if (c === 0 && a === 0) {
                showToast("Debes solicitar al menos 1 bidón de cloro o ácido.", true);
                return;
            }

            btnSendConfirmar.disabled = true;
            btnSendConfirmar.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1.1rem; animation: spin 1s linear infinite;">sync</span><span>Enviando...</span>`;
            
            const ok = await enviarNuevoPedidoPro(c, a, n);
            
            btnSendConfirmar.disabled = false;
            btnSendConfirmar.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1.1rem;">send</span><span>Confirmar y Enviar</span>`;

            if (ok) {
                cerrarModalConfirmar();
                const inpTabNotas = document.getElementById('inpProTabOrderNotas');
                if (inpTabNotas) inpTabNotas.value = "";
                const modalSolicitar = document.getElementById('modalSolicitarReposicion');
                if (modalSolicitar) modalSolicitar.style.display = 'none';
            }
        };
    }

    // Botón Enviar Pedido desde Tab Portal
    const btnTabEnviar = document.getElementById('btnProTabEnviarPedido');
    const inpTabCloro = document.getElementById('inpProTabOrderCloro');
    const inpTabAcido = document.getElementById('inpProTabOrderAcido');
    const inpTabNotas = document.getElementById('inpProTabOrderNotas');

    if (btnTabEnviar) {
        btnTabEnviar.onclick = () => {
            const c = parseInt(inpTabCloro ? inpTabCloro.value : 1) || 0;
            const a = parseInt(inpTabAcido ? inpTabAcido.value : 0) || 0;
            const n = inpTabNotas ? inpTabNotas.value.trim() : "";

            if (c === 0 && a === 0) {
                showToast("Indicá al menos cloro o ácido.", true);
                return;
            }

            abrirModalConfirmarPedido(c, a, n);
        };
    }

    // Botón Enviar Pedido desde Modal de Reposición en Dashboard
    const btnSolSistemaPro = document.getElementById('btnSolSistemaPro');
    if (btnSolSistemaPro) {
        btnSolSistemaPro.onclick = () => {
            const inpSolCant = document.getElementById('inpSolCantBidones');
            const cant = parseInt(inpSolCant ? inpSolCant.value : 1) || 1;
            abrirModalConfirmarPedido(cant, 0, "");
        };
    }

    // 7. Refresh Transacciones
    const btnRefreshTx = document.getElementById('btnProTabRefreshTx');
    if (btnRefreshTx) {
        btnRefreshTx.onclick = async () => {
            if (proClientState.clientDoc) {
                showToast("Actualizando movimientos...");
                await loadProTransactions(proClientState.clientDoc.id);
                renderDosimatProUI();
            }
        };
    }

    // 8. Modales de Edición y Anulación
    const modalEdit = document.getElementById('modalEditarPedidoPro');
    const btnCloseEdit = document.getElementById('btnCloseModalEditarPro');
    const btnCancelEdit = document.getElementById('btnCancelEditPro');
    const btnSaveEdit = document.getElementById('btnSaveEditPro');

    const cerrarEdit = () => { if (modalEdit) modalEdit.style.display = 'none'; };
    if (btnCloseEdit) btnCloseEdit.onclick = cerrarEdit;
    if (btnCancelEdit) btnCancelEdit.onclick = cerrarEdit;

    if (btnSaveEdit) {
        btnSaveEdit.onclick = async () => {
            const reqId = document.getElementById('inpEditProRequestId')?.value;
            const c = parseInt(document.getElementById('inpEditProCloro')?.value || 0);
            const a = parseInt(document.getElementById('inpEditProAcido')?.value || 0);
            const n = document.getElementById('inpEditProNotas')?.value.trim() || "";

            btnSaveEdit.disabled = true;
            btnSaveEdit.innerText = "Guardando...";
            const ok = await guardarEdicionPedidoPro(reqId, c, a, n);
            btnSaveEdit.disabled = false;
            btnSaveEdit.innerText = "Guardar Cambios";
            if (ok) cerrarEdit();
        };
    }

    const modalCancel = document.getElementById('modalConfirmAnularPedidoPro');
    const btnCancelAnular = document.getElementById('btnCancelAnularPro');
    const btnConfirmAnular = document.getElementById('btnConfirmAnularPro');

    const cerrarCancel = () => { if (modalCancel) modalCancel.style.display = 'none'; };
    if (btnCancelAnular) btnCancelAnular.onclick = cerrarCancel;

    if (btnConfirmAnular) {
        btnConfirmAnular.onclick = async () => {
            const reqId = document.getElementById('inpCancelProRequestId')?.value;
            btnConfirmAnular.disabled = true;
            btnConfirmAnular.innerText = "Anulando...";
            await cancelarPedidoPro(reqId);
            btnConfirmAnular.disabled = false;
            btnConfirmAnular.innerText = "Sí, Anular";
            cerrarCancel();
        };
    }

    // Contacto por WhatsApp / Mail en Portal
    const btnWspContact = document.getElementById('btnProTabWspContact');
    const btnLockedWsp = document.getElementById('btnProLockedWsp');
    const btnMailContact = document.getElementById('btnProTabMailContact');

    const triggerWsp = () => {
        const c = proClientState.clientDoc;
        const nombre = c ? `${c.apellido || ''}, ${c.nombre || ''}`.trim() : "Cliente";
        const email = proClientState.customEmail || "";
        const num = globalSoporteWsp || "5491153074195";
        const txt = `Hola! Te contacto desde el Portal Dosimat.\n\n👤 *Cliente:* ${nombre}\n📧 *Email:* ${email}\n\nQuería consultar sobre mi pedido / reposición de bidones.`;
        window.open(`https://wa.me/${num}?text=${encodeURIComponent(txt)}`, '_blank');
    };

    if (btnWspContact) btnWspContact.onclick = triggerWsp;
    if (btnLockedWsp) btnLockedWsp.onclick = triggerWsp;

    if (btnMailContact) {
        btnMailContact.onclick = () => {
            const c = proClientState.clientDoc;
            const nombre = c ? `${c.apellido || ''}, ${c.nombre || ''}`.trim() : "Cliente";
            const email = proClientState.customEmail || "";
            const mailAddr = globalSoporteMail || "soporte@dosimat.com";
            const sub = encodeURIComponent(`Consulta Portal Reposición - ${nombre}`);
            const body = encodeURIComponent(`Hola equipo de Dosimat,\n\nQuería consultar sobre mi cuenta y pedidos de reposición.\n\nCliente: ${nombre}\nEmail: ${email}\n\nMuchas gracias.`);
            window.location.href = `mailto:${mailAddr}?subject=${sub}&body=${body}`;
        };
    }

    // Inicializar módulo de vinculación por CUIT/DNI
    initVincularCuitModule();

    // Sincronizar automáticamente en el inicio
    syncDosimatProClient();
}

function initVincularCuitModule() {
    const modalVincular = document.getElementById('modalVincularCuitPro');
    const btnOpenDashboard = document.getElementById('btnOpenVincularCuitDashboard');
    const btnDismissBanner = document.getElementById('btnDismissRepoBanner');
    const btnCloseModal = document.getElementById('btnCloseModalVincularCuit');
    const btnCancelModal = document.getElementById('btnCancelModalVincularCuit');
    const inpCuit = document.getElementById('inpVincularCuitVal');
    const btnBuscar = document.getElementById('btnBuscarFichaCuit');
    const boxResultado = document.getElementById('boxResultadoFichaCuit');
    const lblNombre = document.getElementById('lblCuitClienteNombre');
    const lblDetalle = document.getElementById('lblCuitClienteDetalle');
    const lblPlan = document.getElementById('lblCuitClientePlan');
    const lblError = document.getElementById('lblVincularCuitError');
    const btnConfirmar = document.getElementById('btnConfirmarVinculacionCuit');

    let tempMatchedClient = null;

    const abrirModal = () => {
        if (inpCuit) inpCuit.value = "";
        if (boxResultado) boxResultado.style.display = 'none';
        if (lblError) { lblError.style.display = 'none'; lblError.innerText = ""; }
        if (btnConfirmar) btnConfirmar.style.display = 'none';
        tempMatchedClient = null;
        if (modalVincular) modalVincular.style.display = 'flex';
    };

    const cerrarModal = () => {
        if (modalVincular) modalVincular.style.display = 'none';
    };

    const btnProTabVincular = document.getElementById('btnProTabVincularCuit');
    const btnProTabNotClientVincular = document.getElementById('btnProTabNotClientVincularCuit');

    if (btnOpenDashboard) btnOpenDashboard.onclick = abrirModal;
    if (btnProTabVincular) btnProTabVincular.onclick = abrirModal;
    if (btnProTabNotClientVincular) btnProTabNotClientVincular.onclick = abrirModal;
    if (btnCloseModal) btnCloseModal.onclick = cerrarModal;
    if (btnCancelModal) btnCancelModal.onclick = cerrarModal;

    if (btnDismissBanner) {
        btnDismissBanner.onclick = () => {
            const key = "dosimat_ignorar_banner_repo_" + (currentMac || 'global');
            localStorage.setItem(key, "true");
            const banner = document.getElementById('bannerUnlinkedRepoPro');
            if (banner) banner.style.display = 'none';
            if (currentMac && typeof db !== "undefined" && db) {
                try {
                    updateDoc(doc(db, "equipos", currentMac), { ignorar_banner_repo: true }).catch(()=>{});
                } catch(e) {}
            }
            showToast("Aviso descartado. Podés gestionar tus bidones y recambios manualmente.");
        };
    }

    if (btnBuscar) {
        btnBuscar.onclick = async () => {
            const rawVal = inpCuit ? inpCuit.value.trim() : "";
            const cleanDigits = rawVal.replace(/\D/g, "");

            if (!rawVal || (cleanDigits.length < 6 && !rawVal.includes("@"))) {
                if (lblError) {
                    lblError.innerText = "Por favor ingresá un CUIT, DNI o número de teléfono válido (mínimo 6 dígitos).";
                    lblError.style.display = 'block';
                }
                return;
            }

            if (lblError) lblError.style.display = 'none';
            if (boxResultado) boxResultado.style.display = 'none';
            if (btnConfirmar) btnConfirmar.style.display = 'none';
            btnBuscar.disabled = true;
            btnBuscar.innerText = "Buscando...";

            try {
                if (!proDb) return;
                await ensureProAuth();

                const snap = await getDocs(collection(proDb, "clients"));
                let matched = null;

                for (const docSnap of snap.docs) {
                    const d = docSnap.data();
                    const cuitStr = String(d.cuit_dni || "").replace(/\D/g, "");
                    const telStr = String(d.telefono || "").replace(/\D/g, "");
                    const mailStr = String(d.mail || "").toLowerCase();

                    if (cleanDigits && (cuitStr.includes(cleanDigits) || telStr.includes(cleanDigits))) {
                        matched = { id: docSnap.id, ...d };
                        break;
                    } else if (rawVal.includes("@") && mailStr.includes(rawVal.toLowerCase())) {
                        matched = { id: docSnap.id, ...d };
                        break;
                    }
                }

                if (matched) {
                    tempMatchedClient = matched;
                    if (lblNombre) lblNombre.innerText = `${matched.apellido || ''}, ${matched.nombre || ''}`.trim() || "Cliente";
                    if (lblDetalle) lblDetalle.innerText = `${matched.direccion || ''} ${matched.localidad ? '(' + matched.localidad + ')' : ''}`.trim() || (matched.mail || 'Ficha oficial');
                    const cantB = matched.equipoInstalado?.cantBidones || 1;
                    if (lblPlan) lblPlan.innerText = `${cantB} ${cantB > 1 ? 'Bidones' : 'Bidón'} (${cantB * 27} Litros)`;
                    if (boxResultado) boxResultado.style.display = 'block';
                    if (btnConfirmar) btnConfirmar.style.display = 'inline-block';
                } else {
                    if (lblError) {
                        lblError.innerText = "No encontramos ninguna ficha de cliente con esos datos. Verificá el número o contactá a soporte.";
                        lblError.style.display = 'block';
                    }
                }
            } catch (err) {
                console.error("Error buscando ficha por CUIT:", err);
                if (lblError) {
                    lblError.innerText = "Ocurrió un error al consultar la base de clientes.";
                    lblError.style.display = 'block';
                }
            } finally {
                btnBuscar.disabled = false;
                btnBuscar.innerText = "Buscar";
            }
        };
    }

    if (btnConfirmar) {
        btnConfirmar.onclick = async () => {
            if (!tempMatchedClient) return;

            btnConfirmar.disabled = true;
            btnConfirmar.innerText = "Vinculando...";

            try {
                // 1. Establecer estado vinculado inmediato
                proClientState.isLinked = true;
                proClientState.clientDoc = tempMatchedClient;
                proClientState.clientId = tempMatchedClient.id;

                if (currentMac) {
                    localStorage.setItem("dosimat_pro_client_id_" + currentMac, tempMatchedClient.id);
                    if (tempMatchedClient.mail) {
                        localStorage.setItem("dosimat_pro_email_" + currentMac, tempMatchedClient.mail);
                    }
                    localStorage.removeItem("dosimat_ignorar_banner_repo_" + currentMac);
                }

                const currentAppEmail = (auth.currentUser ? auth.currentUser.email : "") || "";
                if (tempMatchedClient.mail) {
                    proClientState.customEmail = tempMatchedClient.mail;
                } else if (currentAppEmail) {
                    // Si el cliente no tenía correo en Dosimat Pro, asociar el de la sesión actual
                    if (currentMac) localStorage.setItem("dosimat_pro_email_" + currentMac, currentAppEmail);
                    proClientState.customEmail = currentAppEmail;
                    tempMatchedClient.mail = currentAppEmail;
                    if (proDb) {
                        try {
                            await updateDoc(doc(proDb, "clients", tempMatchedClient.id), { mail: currentAppEmail.toLowerCase() });
                        } catch(e) {
                            console.warn("Aviso actualizando mail en clients:", e);
                        }
                    }
                }

                // Guardar vínculo en el equipo en Firestore
                if (currentMac && typeof db !== "undefined" && db) {
                    try {
                        await updateDoc(doc(db, "equipos", currentMac), {
                            pro_client_id: tempMatchedClient.id,
                            pro_client_mail: tempMatchedClient.mail || currentAppEmail || '',
                            pro_client_nombre: `${tempMatchedClient.apellido || ''}, ${tempMatchedClient.nombre || ''}`.trim()
                        });
                    } catch (e) {
                        console.warn("Aviso guardando pro_client_id en equipo:", e);
                    }
                }

                // Sincronizar cantidad de bidones de la ficha oficial
                const cantB = tempMatchedClient.equipoInstalado?.cantBidones;
                if (cantB && Number(cantB) > 0) {
                    bidonConfig.totalBidones = Number(cantB);
                    saveBidonConfigCloud();
                    renderBidonUI();
                }

                cerrarModal();
                renderDosimatProUI();
                renderBidonUI();
                showToast(`¡Equipo vinculado exitosamente con la ficha de ${tempMatchedClient.nombre || 'Cliente'}!`);
                await syncDosimatProClient();
            } catch (e) {
                console.error("Error al confirmar vinculación:", e);
                showToast("No se pudo completar la vinculación.");
            } finally {
                btnConfirmar.disabled = false;
                btnConfirmar.innerText = "Vincular este Equipo";
            }
        };
    }
}

// =========================================================================
// === MÓDULO DE NOTIFICACIONES PUSH MÓVILES (ntfy.sh) ===
// =========================================================================

function getNtfyTopic() {
    if (!currentMac) return "dosimat_----";
    return `dosimat_${currentMac.slice(-4).toLowerCase()}`;
}

function updateNotificacionesPushUI(configNotif) {
    const topic = getNtfyTopic();
    const inpTopic = document.getElementById('inpNtfyTopic');
    const lblModalTopic = document.getElementById('lblNtfyModalTopic');
    const lnkChannel = document.getElementById('lnkOpenNtfyChannel');

    if (inpTopic) inpTopic.value = topic;
    if (lblModalTopic) lblModalTopic.innerText = topic;
    if (lnkChannel) lnkChannel.href = `https://ntfy.sh/${topic}`;

    const notifs = configNotif || (lastConfigData?.notificaciones) || {};
    
    const setChk = (id, key) => {
        const el = document.getElementById(id);
        if (el) el.checked = (notifs[key] !== undefined) ? !!notifs[key] : true;
    };

    setChk('chkNotifInicioDosis', 'inicio_dosis');
    setChk('chkNotifFinDosis', 'fin_dosis');
    setChk('chkNotifBombaApagada', 'bomba_apagada');
    setChk('chkNotifBidonBajo', 'bidon_bajo');
    setChk('chkNotifEquipoPausado', 'equipo_pausado');
    setChk('chkNotifClimaAlerta', 'clima_alerta');
}

async function enviarNotificacionPushNtfy(titulo, mensaje, tag = "bell", prioridad = "default") {
    const topic = getNtfyTopic();
    if (!topic || topic.includes("----")) return;
    try {
        await fetch(`https://ntfy.sh/${topic}`, {
            method: 'POST',
            body: mensaje,
            headers: {
                'Title': titulo,
                'Priority': prioridad,
                'Tags': tag,
                'Actions': 'view, Abrir Dosimat IoT, https://dosimat-iot-v2.web.app'
            }
        });
        console.log(`[NTFY] Notificación enviada a https://ntfy.sh/${topic}: ${titulo}`);
    } catch (e) {
        console.warn("[NTFY] Error enviando push a ntfy:", e);
    }
}

function initNotificacionesPushModule() {
    // 1. Botón copiar canal
    const btnCopy = document.getElementById('btnCopyNtfyTopic');
    if (btnCopy) {
        btnCopy.onclick = async () => {
            const topic = getNtfyTopic();
            if (!topic || topic.includes("----")) {
                showToast("Conecta un equipo para obtener su canal de alertas.", true);
                return;
            }
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(topic);
                } else {
                    const temp = document.createElement("input");
                    temp.value = topic;
                    document.body.appendChild(temp);
                    temp.select();
                    document.execCommand("copy");
                    document.body.removeChild(temp);
                }
                showToast(`📋 Canal copiado: ${topic}`);
            } catch(e) {
                showToast(`Canal: ${topic}`);
            }
        };
    }

    // 2. Modal de instrucciones de instalación en celular
    const modalGuia = document.getElementById('modalGuiaNtfy');
    const btnShowModal = document.getElementById('btnShowNtfyHelpModal');
    const btnCloseModal = document.getElementById('btnCloseModalGuiaNtfy');
    const btnEntendidoModal = document.getElementById('btnEntendidoModalNtfy');

    if (btnShowModal && modalGuia) {
        btnShowModal.onclick = () => {
            const topic = getNtfyTopic();
            const lblModalTopic = document.getElementById('lblNtfyModalTopic');
            if (lblModalTopic) lblModalTopic.innerText = topic;
            modalGuia.style.display = 'flex';
        };
    }
    const cerrarModalNtfy = () => {
        if (modalGuia) modalGuia.style.display = 'none';
    };
    if (btnCloseModal) btnCloseModal.onclick = cerrarModalNtfy;
    if (btnEntendidoModal) btnEntendidoModal.onclick = cerrarModalNtfy;

    // 3. Guardar preferencias
    const btnGuardar = document.getElementById('btnGuardarNotificaciones');
    if (btnGuardar) {
        btnGuardar.onclick = async () => {
            if (!currentMac) {
                customAlert("Conéctate primero a un equipo para guardar las preferencias.");
                return;
            }
            const payload = {
                inicio_dosis: document.getElementById('chkNotifInicioDosis')?.checked ?? true,
                fin_dosis: document.getElementById('chkNotifFinDosis')?.checked ?? true,
                bomba_apagada: document.getElementById('chkNotifBombaApagada')?.checked ?? true,
                bidon_bajo: document.getElementById('chkNotifBidonBajo')?.checked ?? true,
                equipo_pausado: document.getElementById('chkNotifEquipoPausado')?.checked ?? true,
                clima_alerta: document.getElementById('chkNotifClimaAlerta')?.checked ?? true
            };

            btnGuardar.disabled = true;
            btnGuardar.innerText = "Guardando preferencias...";

            try {
                sendCommand({
                    comando: "SET_CONFIG",
                    notificaciones: payload
                });
                showToast("✅ Preferencias de alertas guardadas en el equipo.");
            } catch (e) {
                showToast("Error al guardar preferencias: " + e.message, true);
            } finally {
                btnGuardar.disabled = false;
                btnGuardar.innerText = "Guardar Preferencias de Alertas";
            }
        };
    }

    updateNotificacionesPushUI();
}

function initAppConnectivityMode() {
    const activeMac = currentMac || localStorage.getItem("dosimat_last_mac");
    let savedMode = null;
    if (activeMac) {
        savedMode = localStorage.getItem(`dosimat_connectivity_mode_${activeMac}`);
    }
    if (!savedMode) {
        savedMode = localStorage.getItem("dosimat_connectivity_mode");
    }
    setAppConnectivityMode(savedMode || "WIFI_CLOUD", false, false);
}

// Iniciar módulos al cargar
if (document.readyState === "loading") {
    document.addEventListener('DOMContentLoaded', () => {
        initAppConnectivityMode();
        initPoolCalculator();
        initBidonModule();
        initDosimatProModule();
        initNotificacionesPushModule();
    });
} else {
    initAppConnectivityMode();
    initPoolCalculator();
    initBidonModule();
    initDosimatProModule();
    initNotificacionesPushModule();
}



