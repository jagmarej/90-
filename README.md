# ⚽ Minuto 90' — Guía Rápida de Uso

Aplicación web progresiva (PWA) diseñada para que delegados y cuerpo técnico puedan llevar el control completo de un partido de fútbol a pie de campo, **sin necesidad de conexión a internet**.

---

## 📲 1. Instalación en el móvil (Una sola vez)

Abre el enlace de la aplicación en tu teléfono con internet:

* **En Android (Chrome):**
  1. Pulsa el menú de los tres puntos (`⋮`) arriba a la derecha.
  2. Selecciona **Instalar aplicación** (no *Crear acceso directo*).
* **En iPhone (Safari — *no usar Chrome*):**
  1. Pulsa el botón **Compartir** (cuadrado con flecha hacia arriba).
  2. Baja y selecciona **Añadir a pantalla de inicio** > **Añadir**.

A partir de ese momento tendrás el icono **90'** en tu pantalla y la app funcionará en modo avión o en campos sin cobertura.

---

## ⚙️ 2. Preparar los equipos antes del partido

1. Pulsa **⚙️ Configurar** debajo de **Local** o **Visitante**.
2. Escribe el **Nombre del Equipo**.
3. Pulsa **+ Añadir** en *Jugadores* para introducir **Dorsal** (único y positivo) y **Nombre**:
   * Marca **`T`** para los **11 Titulares** (el contador superior se pondrá en verde al llegar a `11/11`).
   * Marca **`S`** para los **7 Suplentes** (`7/7`).
   * Deja ambos sin marcar para los **Desconvocados**.
* **Demarcación:** `POR` portero, `LAD`/`LAI` lateral, `CED`/`CEI` central, `PVD`/`PVI` pivote, `MCD`/`MCI` mediocentro, `EXD`/`EXI` extremo, `MOD`/`MOI` medio ofensivo, `DCD`/`DCI` delantero (la última letra indica derecho o izquierdo).
* **Ordenar:** por dorsal o por demarcación; las listas de eventos y cambios siguen ese orden. **Agrupar T/S** muestra titulares, suplentes y desconvocados.

4. Pulsa **+ Añadir** en *Cuerpo Técnico* y selecciona su cargo: **`E`** (Entrenador), **`D`** (Delegado), **`S`** (2º Entrenador) o **`F`** (Fisio).
5. Pulsa **Guardar Configuración**.

> 💡 **Truco:** Las plantillas se quedan guardadas en el teléfono de una semana para otra. Además, puedes usar **💾 Guardar Plantilla (.json)** para enviársela por WhatsApp a otro delegado y que la cargue con **📂 Cargar Plantilla**.

---

## ⏱️ 3. Control del cronómetro

* **Iniciar nuevo encuentro:** Pulsa **Nuevo Partido** (arriba a la izquierda, disponible con el reloj parado) para poner marcador y eventos a cero manteniendo tus plantillas.
* **Play / Pause (`▶` / `⏸`):** Arranca o detiene el reloj. El cronómetro usa el reloj interno del teléfono, por lo que **no se atrasa aunque bloquees la pantalla**, y pide confirmación al pausar.
* **🔓 / 🔒 Bloqueo:** mantén pulsado 1 segundo el candado de la parte superior para bloquear todos los botones (por ejemplo, para guardar el móvil en el bolsillo) y otro segundo para desbloquear.
* **🔔 Avisos:** añade minutos para que suene (y vibre en Android). La app debe estar abierta en pantalla.
* **Botones de fase:** con el reloj parado, el izquierdo vuelve a la fase anterior (recuperando su tiempo) y el derecho pasa a la siguiente: `1ª`, `2ª`, `1ªE`, `2ªE` y `P`. **Nuevo Partido** vuelve a `00:00`.
* **Tope automático:** el reloj se para en `60:00`, `105:00`, `115:00` y `130:00`. El tiempo añadido sale en rojo.
* **Penaltis:** al pasar a la fase `P`, el botón **⚽ Gol** cambia a **🎯 Penalti**; púlsalo en cada lanzamiento y marca **Fallado** si no entra. El resultado de la tanda sale entre paréntesis.

---

## 📝 4. Registrar eventos durante el partido

Al pulsar cualquiera de los botones de cada equipo se captura automáticamente el minuto exacto:

* **Tipo de gol (opcional):** Falta, Córner, Penalti, Organizado, Transición o Intercepción. Un segundo toque lo desmarca.
* **💥 Ocasión:** selecciona al rematador y marca el resultado: **⚽ Gol** (y **Propia puerta** si es en meta propia), **Parada**, **Fuera** o **Sin remate**. Si el equipo no tiene jugadores en la lista, puedes guardar el gol o el penalti sin elegir autor. Si los tiene, es obligatorio elegir (salvo propia puerta).
* **🟨 Amarilla / 🟥 Roja:** Selecciona cualquier jugador convocado (titular, suplente o sustituido) o miembro del cuerpo técnico.
  * *Nota:* Si un jugador o técnico recibe **roja directa** o acumula **2 amarillas**, queda expulsado y desaparece automáticamente del resto de listas del partido.
* **🔄 Cambio:** Puedes hacer hasta 7 a la vez. Elige los titulares que **salen** y los suplentes que **entran**: el primero que sale se cambia por el primero que entra, y así sucesivamente. Cada pareja queda como un evento propio, que puedes editar o borrar. El botón muestra las **ventanas** usadas (máximo 3, o 4 con prórroga). Los cambios con el reloj parado no cuentan, y los guardados con menos de un minuto de diferencia son una sola ventana.

---

### Asistencias, ocasiones, faltas y estadísticas

* **Sin jugadores en la plantilla:** las tarjetas y los cambios se pueden guardar sin nombre. Para una segunda amarilla usa el botón **Doble amarilla** (no cuenta como roja directa); en los cambios elige de 1 a 7 jugadores, que cuentan como una sola ventana. Todo cuenta en las estadísticas, que incluyen los cambios y las ventanas usadas.

* **Asistencia:** en cualquier ocasión o gol puedes indicar quién asistió o sacó. El mismo jugador significa directo; **Nadie**, que no intervino nadie.
* **✋ Falta:** se pulsa en el equipo que la comete: quién, a quién y, con el botón **Es penalti**, si lo es.
* **Por jugador:** con plantilla, el Resumen detalla minutos, goles, asistencias, remates, córners y faltas sacados y rematados, faltas, penaltis y tarjetas.
* **Asistencias:** cuentan los pases en jugadas que acaban en ocasión o gol. Los saques de córner, falta y penalti no cuentan como asistencia.
* **Paradas del portero:** se asignan al jugador con demarcación `POR` que esté en el campo en ese momento.
* **Estadísticas:** salen al final del Resumen y del texto copiado. Las ocasiones incluyen los goles.
* Para corregir el protagonista de una ocasión o falta, bórralo y anótalo de nuevo.

---

## 📋 5. Corregir errores, Resumen y Final del partido

* **📋 Resumen:** Muestra toda la cronología ordenada por minutos. Desde aquí puedes:
  * **Editar (`✏️`):** Corregir el jugador, la parte, el minuto/segundo o el texto de cualquier evento.
  * **Borrar (`🗑️`):** Eliminar una acción errónea (recalcula el marcador y revierte cambios automáticamente).
  * **Filtrar por equipo:** pulsa Local o Visitante para ver solo sus eventos; vuelve a pulsarlo para ver ambos.
  * **Todo / Acta:** el tercer botón alterna entre la información completa y el acta, con los goles (incluida la tanda), tarjetas y cambios. Las estadísticas se ven en las dos vistas. Se combina con el filtro de equipo.
  * **📋 Copiar:** Copia en texto plano lo que estás viendo, para pegarlo en WhatsApp.
  * **⬇️ Guardar .txt:** descarga siempre el partido completo.
* **🏁 Final:** Detiene el cronómetro, marca el partido como finalizado y descarga automáticamente en el teléfono el archivo del encuentro con formato `90'-AAAA-MM-DD_HH-MM.txt`.
* **📂 Cargar (arriba a la derecha):** Permite abrir en cualquier otro momento un archivo `90'-....txt` guardado anteriormente para revisar el acta dentro de la aplicación.
