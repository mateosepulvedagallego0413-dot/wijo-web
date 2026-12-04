// =========================================================================
// CONFIGURACIÓN DE SUPABASE (reemplaza SUPABASE_ANON_KEY por la de tu proyecto)
// =========================================================================
const SUPABASE_URL = "https://zhjfsyowaoeahdlipdee.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_xuSOAuAY-YuJiiBC-cGHRA_l_mIQeze";
const BUCKET_PRODUCTOS = "productos";

// Bloqueo de login: 4 errores -> 30 segundos
const MAX_INTENTOS_PIN = 4;
const BLOQUEO_SEGUNDOS = 30;
const STORAGE_BLOQUEO_KEY = "wijo_pin_bloqueo_hasta";
const STORAGE_INTENTOS_KEY = "wijo_pin_intentos";
const STORAGE_ADMIN_AUTH_KEY = "wijo_admin_autenticado";

const supabaseClient =
  SUPABASE_URL.startsWith("http") && SUPABASE_ANON_KEY.length > 20
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

// Estado en memoria
let state = {
  categorias: [],
  productos: [],
  pedidos: [],
  config: {
    whatsapp: "324 3151335",
    correo_contacto: "contacto@wijounderwear.com",
    nombre_asesor: "Asesor WIJO",
    hero_imagen_url: ""
  },
  categoriaActiva: "todas",
  busqueda: "",
  carrito: [],
  fotoOptimizadaBlob: null,
  heroFotoOptimizadaBlob: null,
  intervaloBloqueo: null,
  toastTimeout: null
};

// =========================================================================
// UTILIDADES
// =========================================================================
function formatCOP(valor) {
  const num = Number(valor) || 0;
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
  }).format(num);
}

function limpiarTelefonoWhatsApp(tel) {
  const digitos = String(tel || "").replace(/\D/g, "");
  if (digitos.length === 10) return `57${digitos}`;
  return digitos;
}

function mostrarFeedback(el, texto, esError = false) {
  if (!el) return;
  el.textContent = texto;
  el.classList.remove("hidden");
  el.style.borderColor = esError ? "var(--danger)" : "var(--border-accent)";
}

function ocultarFeedback(el) {
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
}

// =========================================================================
// OPTIMIZACIÓN AUTOMÁTICA DE IMÁGENES EN EL NAVEGADOR (EN SEGUNDO PLANO)
// =========================================================================
async function optimizarImagenArchivo(file, maxLado = 1100, calidad = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer el archivo de imagen."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Archivo de imagen inválido."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxLado || height > maxLado) {
          if (width >= height) {
            height = Math.round((height * maxLado) / width);
            width = maxLado;
          } else {
            width = Math.round((width * maxLado) / height);
            height = maxLado;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Error al comprimir la imagen."));
              return;
            }
            resolve({
              blob,
              extension: "webp",
              width,
              height
            });
          },
          "image/webp",
          calidad
        );
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function subirFotoOptimizadaASupabase(blob, prefijo = "prod") {
  if (!supabaseClient) {
    throw new Error("Configura SUPABASE_URL y SUPABASE_ANON_KEY en app.js para subir fotos.");
  }
  const fileName = `${prefijo}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.webp`;
  const { error } = await supabaseClient.storage
    .from(BUCKET_PRODUCTOS)
    .upload(fileName, blob, {
      contentType: "image/webp",
      upsert: false
    });

  if (error) throw error;

  const { data } = supabaseClient.storage.from(BUCKET_PRODUCTOS).getPublicUrl(fileName);
  return data.publicUrl;
}

// =========================================================================
// CARGA DE DATOS DESDE SUPABASE
// =========================================================================
async function cargarConfiguracion() {
  if (!supabaseClient) {
    renderContactoPublico();
    llenarFormularioInformacion();
    return;
  }
  const { data, error } = await supabaseClient
    .from("configuracion_tienda")
    .select("whatsapp, correo_contacto, nombre_asesor, hero_imagen_url")
    .eq("id", 1)
    .single();

  if (!error && data) {
    state.config = {
      whatsapp: data.whatsapp || "324 3151335",
      correo_contacto: data.correo_contacto || "contacto@wijounderwear.com",
      nombre_asesor: data.nombre_asesor || "Asesor WIJO",
      hero_imagen_url: data.hero_imagen_url || ""
    };
  }
  renderContactoPublico();
  llenarFormularioInformacion();
}

async function cargarCatalogo() {
  if (!supabaseClient) {
    renderCategorias();
    renderProductos();
    return;
  }

  const [{ data: cats }, { data: prods }] = await Promise.all([
    supabaseClient.from("categorias").select("*").eq("activa", true).order("orden", { ascending: true }),
    supabaseClient.from("productos").select("*").eq("archivado", false).order("creado_en", { ascending: false })
  ]);

  state.categorias = cats || [];
  state.productos = prods || [];

  renderCategorias();
  renderProductos();
  poblarSelectCategoriasProducto();
  renderAdminCategorias();
  renderAdminProductos();
}

async function cargarPedidos() {
  if (!supabaseClient) {
    renderAdminPedidos();
    return;
  }
  const { data, error } = await supabaseClient
    .from("pedidos")
    .select("*")
    .order("creado_en", { ascending: false });

  if (!error) {
    state.pedidos = data || [];
  }
  renderAdminPedidos();
}

// =========================================================================
// RENDERIZADO VISTA CLIENTE
// =========================================================================
function renderContactoPublico() {
  document.getElementById("texto-asesor").textContent = state.config.nombre_asesor;
  document.getElementById("footer-asesor").textContent = state.config.nombre_asesor;
  document.getElementById("footer-whatsapp").textContent = state.config.whatsapp;
  document.getElementById("footer-correo").textContent = state.config.correo_contacto;

  const imgEl = document.getElementById("hero-imagen");
  const placeholderEl = document.getElementById("hero-imagen-placeholder");
  if (state.config.hero_imagen_url) {
    imgEl.src = state.config.hero_imagen_url;
    imgEl.classList.remove("hidden");
    placeholderEl.classList.add("hidden");
  } else {
    imgEl.src = "";
    imgEl.classList.add("hidden");
    placeholderEl.classList.remove("hidden");
  }
}

function renderCategorias() {
  const wrap = document.getElementById("filtros-categoria");
  wrap.innerHTML = "";

  const btnTodas = document.createElement("button");
  btnTodas.type = "button";
  btnTodas.className = `pill-btn ${state.categoriaActiva === "todas" ? "active" : ""}`;
  btnTodas.textContent = "Todo";
  btnTodas.addEventListener("click", () => {
    state.categoriaActiva = "todas";
    renderCategorias();
    renderProductos();
  });
  wrap.appendChild(btnTodas);

  state.categorias.forEach((cat) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill-btn ${state.categoriaActiva === cat.id ? "active" : ""}`;
    btn.textContent = cat.nombre;
    btn.addEventListener("click", () => {
      state.categoriaActiva = cat.id;
      renderCategorias();
      renderProductos();
    });
    wrap.appendChild(btn);
  });
}

function renderProductos() {
  const grid = document.getElementById("grid-productos");
  const catMap = new Map(state.categorias.map((c) => [c.id, c.nombre]));

  const filtrados = state.productos.filter((p) => {
    if (!p.activo || p.archivado) return false;
    if (state.categoriaActiva !== "todas" && p.categoria_id !== state.categoriaActiva) return false;
    if (state.busqueda.trim()) {
      const q = state.busqueda.trim().toLowerCase();
      const matchNombre = (p.nombre || "").toLowerCase().includes(q);
      const matchDesc = (p.descripcion || "").toLowerCase().includes(q);
      if (!matchNombre && !matchDesc) return false;
    }
    return true;
  });

  if (!filtrados.length) {
    grid.innerHTML = `<p class="muted">No hay productos disponibles con este filtro.</p>`;
    return;
  }

  grid.innerHTML = "";
  filtrados.forEach((prod) => {
    const agotado = Number(prod.stock) <= 0;
    const tallas = Array.isArray(prod.tallas) && prod.tallas.length ? prod.tallas : ["S", "M", "L", "XL"];
    const card = document.createElement("article");
    card.className = "product-card";

    card.innerHTML = `
      <div class="product-img-wrap">
        ${
          prod.imagen_url
            ? `<img src="${prod.imagen_url}" alt="${prod.nombre}" loading="lazy" />`
            : `<span class="muted">Sin foto</span>`
        }
      </div>
      <div class="product-body">
        <span class="product-cat">${catMap.get(prod.categoria_id) || "WIJO"}</span>
        <h3 class="product-title">${prod.nombre}</h3>
        <p class="product-desc">${prod.descripcion || ""}</p>
        <div class="price-row">
          <span class="price-now">${formatCOP(prod.precio)}</span>
          ${prod.precio_anterior ? `<span class="price-old">${formatCOP(prod.precio_anterior)}</span>` : ""}
        </div>
      </div>
      <div class="product-controls">
        <select class="size-select" aria-label="Talla para ${prod.nombre}" ${agotado ? "disabled" : ""}>
          ${tallas.map((t) => `<option value="${t}">${t}</option>`).join("")}
        </select>
        <button type="button" class="btn btn-primary btn-sm" style="flex:1" ${agotado ? "disabled" : ""}>
          ${agotado ? "Agotado" : "Agregar"}
        </button>
      </div>
    `;

    const selectTalla = card.querySelector(".size-select");
    const btnAgregar = card.querySelector("button");
    if (!agotado) {
      btnAgregar.addEventListener("click", () => {
        agregarAlCarrito(prod, selectTalla.value);
      });
    }

    grid.appendChild(card);
  });
}

// =========================================================================
// CARRITO Y PEDIDO A WHATSAPP
// =========================================================================
function mostrarToastCarrito(mensaje) {
  const toast = document.getElementById("toast-notificacion");
  if (!toast) return;

  toast.textContent = mensaje;
  toast.classList.remove("hidden");

  if (state.toastTimeout) {
    clearTimeout(state.toastTimeout);
  }
  state.toastTimeout = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2600);
}

function animarBotonCarrito() {
  const btn = document.getElementById("btn-abrir-carrito");
  if (!btn) return;
  btn.classList.remove("cart-bump");
  void btn.offsetWidth;
  btn.classList.add("cart-bump");
}

function agregarAlCarrito(producto, talla) {
  const existente = state.carrito.find(
    (item) => item.producto_id === producto.id && item.talla === talla
  );

  if (existente) {
    existente.cantidad += 1;
    existente.subtotal = existente.cantidad * existente.precio_unitario;
  } else {
    state.carrito.push({
      producto_id: producto.id,
      nombre: producto.nombre,
      talla,
      cantidad: 1,
      precio_unitario: Number(producto.precio),
      subtotal: Number(producto.precio)
    });
  }

  renderCarrito();
  animarBotonCarrito();
  mostrarToastCarrito(`✓ ${producto.nombre} (Talla ${talla}) agregado al carrito`);
}

function renderCarrito() {
  const lista = document.getElementById("lista-carrito");
  const contador = document.getElementById("carrito-contador");
  const totalEl = document.getElementById("carrito-total");
  const btnCarrito = document.getElementById("btn-abrir-carrito");

  const totalUnidades = state.carrito.reduce((acc, i) => acc + i.cantidad, 0);
  const totalCOP = state.carrito.reduce((acc, i) => acc + i.subtotal, 0);

  contador.textContent = String(totalUnidades);
  totalEl.textContent = formatCOP(totalCOP);

  if (btnCarrito) {
    btnCarrito.classList.toggle("has-items", totalUnidades > 0);
  }

  if (!state.carrito.length) {
    lista.innerHTML = `<p class="muted">Tu carrito está vacío.</p>`;
    return;
  }

  lista.innerHTML = "";
  state.carrito.forEach((item, idx) => {
    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div>
        <strong>${item.nombre}</strong>
        <div class="muted">Talla: ${item.talla} · ${formatCOP(item.subtotal)}</div>
      </div>
      <div class="qty-controls">
        <button type="button" class="icon-btn btn-menos" aria-label="Restar">−</button>
        <span>${item.cantidad}</span>
        <button type="button" class="icon-btn btn-mas" aria-label="Sumar">+</button>
      </div>
    `;

    row.querySelector(".btn-menos").addEventListener("click", () => {
      if (item.cantidad > 1) {
        item.cantidad -= 1;
        item.subtotal = item.cantidad * item.precio_unitario;
      } else {
        state.carrito.splice(idx, 1);
      }
      renderCarrito();
    });

    row.querySelector(".btn-mas").addEventListener("click", () => {
      item.cantidad += 1;
      item.subtotal = item.cantidad * item.precio_unitario;
      renderCarrito();
    });

    lista.appendChild(row);
  });
}

function construirMensajeWhatsApp(nombreCliente, items, total) {
  const lineas = items.map(
    (i) => `• ${i.nombre} (Talla ${i.talla}) x${i.cantidad} — ${formatCOP(i.subtotal)}`
  );
  return [
    `Hola, soy *${nombreCliente}*. Quiero hacer el siguiente pedido en WIJO UNDERWEAR:`,
    "",
    ...lineas,
    "",
    `*Total:* ${formatCOP(total)}`
  ].join("\n");
}

document.getElementById("form-pedido-whatsapp").addEventListener("submit", async (e) => {
  e.preventDefault();
  const feedback = document.getElementById("mensaje-pedido");
  ocultarFeedback(feedback);

  const nombreCliente = document.getElementById("cliente-nombre").value.trim();
  if (!nombreCliente) {
    mostrarFeedback(feedback, "Por favor escribe tu nombre.", true);
    return;
  }
  if (!state.carrito.length) {
    mostrarFeedback(feedback, "Agrega al menos un producto al carrito.", true);
    return;
  }

  const total = state.carrito.reduce((acc, i) => acc + i.subtotal, 0);
  const itemsSnapshot = state.carrito.map((i) => ({ ...i }));

  try {
    if (supabaseClient) {
      const { error } = await supabaseClient.from("pedidos").insert({
        cliente_nombre: nombreCliente,
        items: itemsSnapshot,
        total,
        confirmado: false,
        stock_descontado: false
      });
      if (error) throw error;
    }

    const telLimpio = limpiarTelefonoWhatsApp(state.config.whatsapp);
    const textoWA = encodeURIComponent(construirMensajeWhatsApp(nombreCliente, itemsSnapshot, total));
    const urlWA = `https://wa.me/${telLimpio}?text=${textoWA}`;

    state.carrito = [];
    document.getElementById("cliente-nombre").value = "";
    renderCarrito();
    mostrarFeedback(feedback, "Pedido registrado como pendiente. Abriendo WhatsApp...");

    window.open(urlWA, "_blank", "noopener,noreferrer");
  } catch (err) {
    mostrarFeedback(feedback, `No se pudo registrar el pedido: ${err.message}`, true);
  }
});

// =========================================================================
// LOGIN DE ADMINISTRADOR CON BLOQUEO DE 30s TRAS 4 ERRORES
// =========================================================================
function obtenerBloqueoRestanteSegundos() {
  const hasta = Number(localStorage.getItem(STORAGE_BLOQUEO_KEY) || 0);
  const diff = Math.ceil((hasta - Date.now()) / 1000);
  return diff > 0 ? diff : 0;
}

function refrescarEstadoBloqueoLogin() {
  const seg = obtenerBloqueoRestanteSegundos();
  const alerta = document.getElementById("estado-bloqueo-pin");
  const btnSubmit = document.getElementById("btn-submit-pin");
  const inputPin = document.getElementById("input-pin-login");

  if (seg > 0) {
    alerta.textContent = `Demasiados intentos fallidos. Espera ${seg} segundos para volver a intentar.`;
    alerta.classList.remove("hidden");
    btnSubmit.disabled = true;
    inputPin.disabled = true;
  } else {
    alerta.classList.add("hidden");
    btnSubmit.disabled = false;
    inputPin.disabled = false;
    if (state.intervaloBloqueo) {
      clearInterval(state.intervaloBloqueo);
      state.intervaloBloqueo = null;
    }
  }
}

function iniciarContadorBloqueo() {
  const hasta = Date.now() + BLOQUEO_SEGUNDOS * 1000;
  localStorage.setItem(STORAGE_BLOQUEO_KEY, String(hasta));
  localStorage.setItem(STORAGE_INTENTOS_KEY, "0");
  refrescarEstadoBloqueoLogin();

  if (state.intervaloBloqueo) clearInterval(state.intervaloBloqueo);
  state.intervaloBloqueo = setInterval(refrescarEstadoBloqueoLogin, 1000);
}

document.getElementById("form-login-pin").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (obtenerBloqueoRestanteSegundos() > 0) {
    refrescarEstadoBloqueoLogin();
    return;
  }

  const feedback = document.getElementById("feedback-login-pin");
  ocultarFeedback(feedback);
  const pinIngresado = document.getElementById("input-pin-login").value.trim();

  let esValido = false;
  if (supabaseClient) {
    const { data, error } = await supabaseClient.rpc("verificar_pin_admin", {
      pin_ingresado: pinIngresado
    });
    esValido = !error && Boolean(data);
  } else {
    esValido = pinIngresado === "2026";
  }

  if (esValido) {
    localStorage.setItem(STORAGE_INTENTOS_KEY, "0");
    localStorage.removeItem(STORAGE_BLOQUEO_KEY);
    sessionStorage.setItem(STORAGE_ADMIN_AUTH_KEY, "1");
    document.getElementById("input-pin-login").value = "";
    cerrarModalLogin();
    await activarVistaAdmin();
  } else {
    const intentosActuales = Number(localStorage.getItem(STORAGE_INTENTOS_KEY) || 0) + 1;
    localStorage.setItem(STORAGE_INTENTOS_KEY, String(intentosActuales));

    if (intentosActuales >= MAX_INTENTOS_PIN) {
      iniciarContadorBloqueo();
    } else {
      const restantes = MAX_INTENTOS_PIN - intentosActuales;
      mostrarFeedback(
        feedback,
        `PIN incorrecto. Te quedan ${restantes} ${restantes === 1 ? "intento" : "intentos"} antes del bloqueo de 30s.`,
        true
      );
    }
  }
});

async function activarVistaAdmin() {
  document.getElementById("vista-cliente").classList.add("hidden");
  document.getElementById("vista-admin").classList.remove("hidden");
  await Promise.all([cargarCatalogo(), cargarPedidos(), cargarConfiguracion()]);
}

function cerrarSesionAdmin() {
  sessionStorage.removeItem(STORAGE_ADMIN_AUTH_KEY);
  document.getElementById("menu-admin-desplegable").classList.add("hidden");
  document.getElementById("vista-admin").classList.add("hidden");
  document.getElementById("vista-cliente").classList.remove("hidden");
}

// =========================================================================
// MENÚ DESPLEGABLE (☰) Y NAVEGACIÓN DEL ADMINISTRADOR
// =========================================================================
const menuAdmin = document.getElementById("menu-admin-desplegable");
const btnHamburguesa = document.getElementById("btn-menu-hamburguesa");

btnHamburguesa.addEventListener("click", () => {
  const estaAbierto = !menuAdmin.classList.contains("hidden");
  menuAdmin.classList.toggle("hidden", estaAbierto);
  btnHamburguesa.setAttribute("aria-expanded", String(!estaAbierto));
});

document.getElementById("btn-cerrar-menu-admin").addEventListener("click", () => {
  menuAdmin.classList.add("hidden");
  btnHamburguesa.setAttribute("aria-expanded", "false");
});

const titulosPestanas = {
  inventario: "Inventario",
  pedidos: "Pedidos / Facturas",
  seguridad: "Seguridad",
  informacion: "Información"
};

document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const tab = btn.dataset.adminTab;
    document.querySelectorAll(".admin-nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");

    document.querySelectorAll(".admin-tab").forEach((sec) => sec.classList.add("hidden"));
    document.getElementById(`tab-${tab}`).classList.remove("hidden");
    document.getElementById("admin-seccion-activa-label").textContent = titulosPestanas[tab] || tab;

    menuAdmin.classList.add("hidden");
    btnHamburguesa.setAttribute("aria-expanded", "false");

    if (tab === "pedidos") await cargarPedidos();
    if (tab === "informacion") await cargarConfiguracion();
  });
});

// =========================================================================
// ADMIN 1: INVENTARIO (FORMULARIO SOLO NUEVOS + AUTOGUARDADO DE FOTO EN FILA)
// =========================================================================
function poblarSelectCategoriasProducto() {
  const sel = document.getElementById("producto-categoria");
  const valorActual = sel.value;
  sel.innerHTML = state.categorias
    .map((c) => `<option value="${c.id}">${c.nombre}</option>`)
    .join("");
  if (valorActual) sel.value = valorActual;
}

function renderAdminCategorias() {
  const cont = document.getElementById("lista-admin-categorias");
  if (!state.categorias.length) {
    cont.innerHTML = `<p class="muted">Sin categorías registradas.</p>`;
    return;
  }

  cont.innerHTML = "";
  state.categorias.forEach((cat) => {
    const item = document.createElement("div");
    item.className = "list-item";
    item.innerHTML = `
      <strong>${cat.nombre}</strong>
      <div class="qty-controls">
        <button type="button" class="btn btn-outline btn-sm btn-edit-cat">Editar</button>
        <button type="button" class="btn btn-danger btn-sm btn-del-cat">Eliminar</button>
      </div>
    `;

    item.querySelector(".btn-edit-cat").addEventListener("click", () => {
      document.getElementById("categoria-edit-id").value = cat.id;
      document.getElementById("categoria-nombre").value = cat.nombre;
      document.getElementById("btn-cancelar-categoria").classList.remove("hidden");
    });

    item.querySelector(".btn-del-cat").addEventListener("click", async () => {
      if (!supabaseClient) return;
      await supabaseClient.from("categorias").update({ activa: false }).eq("id", cat.id);
      await cargarCatalogo();
    });

    cont.appendChild(item);
  });
}

document.getElementById("btn-cancelar-categoria").addEventListener("click", () => {
  document.getElementById("categoria-edit-id").value = "";
  document.getElementById("categoria-nombre").value = "";
  document.getElementById("btn-cancelar-categoria").classList.add("hidden");
});

document.getElementById("form-categoria").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!supabaseClient) return;

  const idEdit = document.getElementById("categoria-edit-id").value;
  const nombre = document.getElementById("categoria-nombre").value.trim();
  if (!nombre) return;

  if (idEdit) {
    await supabaseClient.from("categorias").update({ nombre }).eq("id", idEdit);
  } else {
    await supabaseClient.from("categorias").insert({ nombre, orden: state.categorias.length + 1 });
  }

  document.getElementById("categoria-edit-id").value = "";
  document.getElementById("categoria-nombre").value = "";
  document.getElementById("btn-cancelar-categoria").classList.add("hidden");
  await cargarCatalogo();
});

// Compresión automática silenciosa al elegir foto para producto nuevo
document.getElementById("producto-foto").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  state.fotoOptimizadaBlob = null;
  if (!file) return;

  try {
    const res = await optimizarImagenArchivo(file);
    state.fotoOptimizadaBlob = res.blob;
  } catch (err) {
    console.error(err.message);
  }
});

function limpiarFormularioProducto() {
  document.getElementById("producto-imagen-actual").value = "";
  document.getElementById("form-producto").reset();
  document.getElementById("producto-tallas").value = "S, M, L, XL";
  document.getElementById("producto-stock").value = "10";
  document.getElementById("producto-activo").checked = true;
  state.fotoOptimizadaBlob = null;
}

document.getElementById("btn-limpiar-producto").addEventListener("click", () => {
  limpiarFormularioProducto();
  ocultarFeedback(document.getElementById("feedback-producto-nuevo"));
});

// El formulario superior crea ÚNICAMENTE productos nuevos
document.getElementById("form-producto").addEventListener("submit", async (e) => {
  e.preventDefault();
  const feedback = document.getElementById("feedback-producto-nuevo");
  ocultarFeedback(feedback);

  if (!supabaseClient) {
    mostrarFeedback(feedback, "Configura Supabase antes de guardar productos.", true);
    return;
  }

  try {
    let imagenUrl = "";
    if (state.fotoOptimizadaBlob) {
      imagenUrl = await subirFotoOptimizadaASupabase(state.fotoOptimizadaBlob, "prod");
    }

    const precioAnteriorRaw = document.getElementById("producto-precio-anterior").value;
    const tallas = document
      .getElementById("producto-tallas")
      .value.split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      nombre: document.getElementById("producto-nombre").value.trim(),
      categoria_id: document.getElementById("producto-categoria").value || null,
      stock: Number(document.getElementById("producto-stock").value) || 0,
      precio: Number(document.getElementById("producto-precio").value) || 0,
      precio_anterior: precioAnteriorRaw ? Number(precioAnteriorRaw) : null,
      tallas: tallas.length ? tallas : ["S", "M", "L", "XL"],
      descripcion: document.getElementById("producto-descripcion").value.trim(),
      imagen_url: imagenUrl,
      activo: document.getElementById("producto-activo").checked,
      archivado: false,
      actualizado_en: new Date().toISOString()
    };

    const { error } = await supabaseClient.from("productos").insert(payload);
    if (error) throw error;

    limpiarFormularioProducto();
    await cargarCatalogo();
    mostrarFeedback(feedback, "Producto nuevo agregado correctamente.");
  } catch (err) {
    mostrarFeedback(feedback, `Error al agregar producto: ${err.message}`, true);
  }
});

function renderAdminProductos() {
  const wrap = document.getElementById("lista-admin-productos");
  const filtro = (document.getElementById("admin-buscar-producto")?.value || "").trim().toLowerCase();

  const lista = state.productos.filter(
    (p) => !p.archivado && (!filtro || (p.nombre || "").toLowerCase().includes(filtro))
  );

  if (!lista.length) {
    wrap.innerHTML = `<p class="muted">No hay productos para mostrar.</p>`;
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Foto</th>
          <th>Nombre</th>
          <th>Categoría</th>
          <th>Precio</th>
          <th>Stock</th>
          <th>Tallas</th>
          <th>Visible</th>
          <th>Acciones</th>
        </tr>
      </thead>
      <tbody>
        ${lista
          .map((p) => {
            const opcionesCat = state.categorias
              .map(
                (c) =>
                  `<option value="${c.id}" ${c.id === p.categoria_id ? "selected" : ""}>${c.nombre}</option>`
              )
              .join("");

            return `
          <tr data-fila-prod="${p.id}">
            <td style="min-width: 155px;">
              <div style="display:flex; flex-direction:column; gap:6px;">
                <div class="fila-foto-preview" style="display:flex; align-items:center; gap:8px;">
                  ${
                    p.imagen_url
                      ? `<img src="${p.imagen_url}" alt="${p.nombre}" style="width:48px; height:48px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />`
                      : `<span class="muted" style="font-size:0.78rem;">Sin foto</span>`
                  }
                  <span class="muted fila-foto-estado" style="font-size:0.75rem;"></span>
                </div>
                <input type="file" accept="image/*" class="file-input fila-foto" aria-label="Cambiar foto de ${p.nombre}" />
              </div>
            </td>
            <td style="min-width: 165px;">
              <input type="text" class="input fila-nombre" value="${(p.nombre || "").replace(/"/g, "&quot;")}" style="padding:7px 9px; font-size:0.86rem;" />
            </td>
            <td style="min-width: 145px;">
              <select class="input fila-cat" style="padding:7px 9px; font-size:0.86rem;">
                ${opcionesCat}
              </select>
            </td>
            <td style="min-width: 110px;">
              <input type="number" min="0" step="100" class="input fila-precio" value="${Number(p.precio) || 0}" style="padding:7px 9px; font-size:0.86rem;" />
            </td>
            <td style="min-width: 82px;">
              <input type="number" min="0" class="input fila-stock" value="${Number(p.stock) || 0}" style="padding:7px 9px; font-size:0.86rem;" />
            </td>
            <td style="min-width: 120px;">
              <input type="text" class="input fila-tallas" value="${((p.tallas || ["S", "M", "L", "XL"])).join(", ")}" style="padding:7px 9px; font-size:0.86rem;" />
            </td>
            <td>
              <input type="checkbox" class="fila-activo" ${p.activo ? "checked" : ""} aria-label="Visible en tienda" />
            </td>
            <td style="min-width: 155px;">
              <div class="qty-controls">
                <button type="button" class="btn btn-primary btn-sm fila-guardar">Guardar</button>
                <button type="button" class="btn btn-danger btn-sm fila-archivar">Archivar</button>
              </div>
            </td>
          </tr>
        `;
          })
          .join("")}
      </tbody>
    </table>
  `;

  // Optimización automática + subida + guardado inmediato de imagen al elegir archivo
  wrap.querySelectorAll(".fila-foto").forEach((inputFile) => {
    inputFile.addEventListener("change", async (e) => {
      const feedbackFila = document.getElementById("feedback-inventario-fila");
      ocultarFeedback(feedbackFila);

      const tr = e.target.closest("tr");
      const prodId = tr?.dataset.filaProd;
      const prodOriginal = state.productos.find((x) => x.id === prodId);
      const file = e.target.files?.[0];
      if (!prodId || !prodOriginal || !file || !supabaseClient) return;

      const estadoEl = tr.querySelector(".fila-foto-estado");
      inputFile.disabled = true;
      if (estadoEl) estadoEl.textContent = "Optimizando y subiendo...";

      try {
        const optimizada = await optimizarImagenArchivo(file);
        const nuevaUrl = await subirFotoOptimizadaASupabase(optimizada.blob, "prod");

        const { error } = await supabaseClient
          .from("productos")
          .update({
            imagen_url: nuevaUrl,
            actualizado_en: new Date().toISOString()
          })
          .eq("id", prodId);

        if (error) throw error;

        prodOriginal.imagen_url = nuevaUrl;
        const previewWrap = tr.querySelector(".fila-foto-preview");
        if (previewWrap) {
          previewWrap.innerHTML = `
            <img src="${nuevaUrl}" alt="${prodOriginal.nombre}" style="width:48px; height:48px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />
            <span class="muted fila-foto-estado" style="font-size:0.75rem;">Guardada</span>
          `;
        }
        renderProductos();
        mostrarFeedback(
          feedbackFila,
          `Foto optimizada y guardada automáticamente para "${prodOriginal.nombre}".`
        );
      } catch (err) {
        if (estadoEl) estadoEl.textContent = "";
        mostrarFeedback(
          feedbackFila,
          `No se pudo guardar la foto automáticamente: ${err.message}`,
          true
        );
      } finally {
        inputFile.value = "";
        inputFile.disabled = false;
      }
    });
  });

  // Guardar cambios de campos de texto, categoría, precio, stock, tallas y visibilidad
  wrap.querySelectorAll(".fila-guardar").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const feedbackFila = document.getElementById("feedback-inventario-fila");
      ocultarFeedback(feedbackFila);

      const tr = btn.closest("tr");
      const prodId = tr?.dataset.filaProd;
      const prodOriginal = state.productos.find((x) => x.id === prodId);
      if (!prodId || !prodOriginal || !supabaseClient) return;

      btn.disabled = true;
      btn.textContent = "Guardando...";

      try {
        const nombre = tr.querySelector(".fila-nombre").value.trim();
        const categoriaId = tr.querySelector(".fila-cat").value || null;
        const precio = Number(tr.querySelector(".fila-precio").value) || 0;
        const stock = Number(tr.querySelector(".fila-stock").value) || 0;
        const tallas = tr
          .querySelector(".fila-tallas")
          .value.split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        const activo = tr.querySelector(".fila-activo").checked;

        const { error } = await supabaseClient
          .from("productos")
          .update({
            nombre,
            categoria_id: categoriaId,
            precio,
            stock,
            tallas: tallas.length ? tallas : ["S", "M", "L", "XL"],
            activo,
            actualizado_en: new Date().toISOString()
          })
          .eq("id", prodId);

        if (error) throw error;

        await cargarCatalogo();
        mostrarFeedback(
          document.getElementById("feedback-inventario-fila"),
          `Cambios guardados en "${nombre}".`
        );
      } catch (err) {
        mostrarFeedback(
          document.getElementById("feedback-inventario-fila"),
          `No se pudieron guardar los cambios: ${err.message}`,
          true
        );
      } finally {
        btn.disabled = false;
        btn.textContent = "Guardar";
      }
    });
  });

  // Archivado seguro desde la fila
  wrap.querySelectorAll(".fila-archivar").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tr = btn.closest("tr");
      const prodId = tr?.dataset.filaProd;
      if (!prodId || !supabaseClient) return;

      await supabaseClient
        .from("productos")
        .update({ archivado: true, activo: false, actualizado_en: new Date().toISOString() })
        .eq("id", prodId);
      await cargarCatalogo();
      mostrarFeedback(document.getElementById("feedback-inventario-fila"), "Producto archivado.");
    });
  });
}

document.getElementById("admin-buscar-producto").addEventListener("input", renderAdminProductos);

// =========================================================================
// ADMIN 2: PEDIDOS / FACTURAS
// =========================================================================
function renderAdminPedidos() {
  const wrap = document.getElementById("lista-admin-pedidos");
  if (!state.pedidos.length) {
    wrap.innerHTML = `<p class="muted">No hay pedidos registrados todavía.</p>`;
    return;
  }

  wrap.innerHTML = "";
  state.pedidos.forEach((ped) => {
    const itemsTexto = Array.isArray(ped.items)
      ? ped.items.map((i) => `${i.nombre} (${i.talla}) x${i.cantidad}`).join(", ")
      : "";

    const item = document.createElement("div");
    item.className = "list-item";
    item.innerHTML = `
      <div>
        <strong>${ped.cliente_nombre}</strong> · <span>${formatCOP(ped.total)}</span>
        <div class="muted">${itemsTexto}</div>
      </div>
      <div class="qty-controls">
        <span class="status-pill ${ped.confirmado ? "status-confirmado" : "status-pendiente"}">
          ${ped.confirmado ? "Confirmado" : "No confirmado"}
        </span>
        ${
          !ped.confirmado
            ? `<button type="button" class="btn btn-primary btn-sm btn-confirmar-ped">Confirmar pedido</button>`
            : ""
        }
      </div>
    `;

    const btnConf = item.querySelector(".btn-confirmar-ped");
    if (btnConf) {
      btnConf.addEventListener("click", async () => {
        if (!supabaseClient) return;
        await supabaseClient.rpc("confirmar_pedido_y_descontar_stock", { p_pedido_id: ped.id });
        await Promise.all([cargarPedidos(), cargarCatalogo()]);
      });
    }

    wrap.appendChild(item);
  });
}

document.getElementById("btn-refrescar-pedidos").addEventListener("click", cargarPedidos);

// =========================================================================
// ADMIN 3: SEGURIDAD (CAMBIO DE PIN)
// =========================================================================
document.getElementById("form-cambiar-pin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const feedback = document.getElementById("feedback-seguridad");
  ocultarFeedback(feedback);

  const pinActual = document.getElementById("pin-actual").value.trim();
  const pinNuevo = document.getElementById("pin-nuevo").value.trim();
  const pinConfirmar = document.getElementById("pin-confirmar").value.trim();

  if (pinNuevo !== pinConfirmar) {
    mostrarFeedback(feedback, "El nuevo PIN y su confirmación no coinciden.", true);
    return;
  }

  if (!supabaseClient) {
    mostrarFeedback(feedback, "Configura Supabase para guardar el nuevo PIN.", true);
    return;
  }

  const { data, error } = await supabaseClient.rpc("actualizar_pin_admin", {
    pin_actual: pinActual,
    pin_nuevo: pinNuevo
  });

  if (error || !data) {
    mostrarFeedback(feedback, "No se pudo actualizar el PIN. Verifica tu PIN actual.", true);
  } else {
    document.getElementById("form-cambiar-pin").reset();
    mostrarFeedback(feedback, "PIN actualizado correctamente en Supabase.");
  }
});

// =========================================================================
// ADMIN 4: INFORMACIÓN DE CONTACTO + IMAGEN DESTACADA DE INICIO
// =========================================================================
function llenarFormularioInformacion() {
  document.getElementById("config-whatsapp").value = state.config.whatsapp;
  document.getElementById("config-correo").value = state.config.correo_contacto;
  document.getElementById("config-asesor").value = state.config.nombre_asesor;
  document.getElementById("config-hero-imagen-actual").value = state.config.hero_imagen_url || "";
  document.getElementById("config-hero-foto").value = "";
  state.heroFotoOptimizadaBlob = null;

  const previewWrap = document.getElementById("config-hero-preview-wrap");
  const previewImg = document.getElementById("config-hero-preview");
  if (state.config.hero_imagen_url) {
    previewImg.src = state.config.hero_imagen_url;
    previewWrap.classList.remove("hidden");
  } else {
    previewImg.src = "";
    previewWrap.classList.add("hidden");
  }
}

document.getElementById("config-hero-foto").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  state.heroFotoOptimizadaBlob = null;
  if (!file) return;

  try {
    const res = await optimizarImagenArchivo(file, 1280, 0.82);
    state.heroFotoOptimizadaBlob = res.blob;
    const urlTemporal = URL.createObjectURL(res.blob);
    const previewWrap = document.getElementById("config-hero-preview-wrap");
    const previewImg = document.getElementById("config-hero-preview");
    previewImg.src = urlTemporal;
    previewWrap.classList.remove("hidden");
  } catch (err) {
    console.error(err.message);
  }
});

document.getElementById("form-informacion-tienda").addEventListener("submit", async (e) => {
  e.preventDefault();
  const feedback = document.getElementById("feedback-informacion");
  ocultarFeedback(feedback);

  let heroUrl = document.getElementById("config-hero-imagen-actual").value || "";

  try {
    if (state.heroFotoOptimizadaBlob) {
      heroUrl = await subirFotoOptimizadaASupabase(state.heroFotoOptimizadaBlob, "hero");
    }

    const nuevaInfo = {
      whatsapp: document.getElementById("config-whatsapp").value.trim(),
      correo_contacto: document.getElementById("config-correo").value.trim(),
      nombre_asesor: document.getElementById("config-asesor").value.trim(),
      hero_imagen_url: heroUrl,
      actualizado_en: new Date().toISOString()
    };

    if (supabaseClient) {
      const { error } = await supabaseClient
        .from("configuracion_tienda")
        .update(nuevaInfo)
        .eq("id", 1);
      if (error) throw error;
    }

    state.config = {
      whatsapp: nuevaInfo.whatsapp,
      correo_contacto: nuevaInfo.correo_contacto,
      nombre_asesor: nuevaInfo.nombre_asesor,
      hero_imagen_url: nuevaInfo.hero_imagen_url
    };
    state.heroFotoOptimizadaBlob = null;
    renderContactoPublico();
    llenarFormularioInformacion();
    mostrarFeedback(feedback, "Información e imagen de Inicio actualizadas.");
  } catch (err) {
    mostrarFeedback(feedback, `Error al guardar: ${err.message}`, true);
  }
});

// =========================================================================
// EVENTOS DE INTERFAZ (DRAWER, MODAL, BUSCADOR)
// =========================================================================
function abrirDrawer(id) {
  document.getElementById(id).classList.remove("hidden");
}

function cerrarDrawer(id) {
  document.getElementById(id).classList.add("hidden");
}

document.getElementById("btn-abrir-carrito").addEventListener("click", () => abrirDrawer("drawer-carrito"));
document.querySelectorAll("[data-close-drawer]").forEach((btn) => {
  btn.addEventListener("click", () => cerrarDrawer(btn.dataset.closeDrawer));
});

const modalLogin = document.getElementById("modal-login-admin");
function abrirModalLogin() {
  modalLogin.classList.remove("hidden");
  refrescarEstadoBloqueoLogin();
  if (obtenerBloqueoRestanteSegundos() > 0 && !state.intervaloBloqueo) {
    state.intervaloBloqueo = setInterval(refrescarEstadoBloqueoLogin, 1000);
  }
}

function cerrarModalLogin() {
  modalLogin.classList.add("hidden");
  ocultarFeedback(document.getElementById("feedback-login-pin"));
}

document.getElementById("btn-abrir-admin").addEventListener("click", async () => {
  if (sessionStorage.getItem(STORAGE_ADMIN_AUTH_KEY) === "1") {
    await activarVistaAdmin();
  } else {
    abrirModalLogin();
  }
});

document.getElementById("btn-cerrar-modal-login").addEventListener("click", cerrarModalLogin);
document.getElementById("backdrop-login-admin").addEventListener("click", cerrarModalLogin);
document.getElementById("btn-volver-tienda").addEventListener("click", cerrarSesionAdmin);
document.getElementById("btn-cerrar-sesion-admin").addEventListener("click", cerrarSesionAdmin);

document.getElementById("buscador-productos").addEventListener("input", (e) => {
  state.busqueda = e.target.value;
  renderProductos();
});

// Arranque inicial
(async function init() {
  renderCarrito();
  await Promise.all([cargarConfiguracion(), cargarCatalogo()]);
})();
