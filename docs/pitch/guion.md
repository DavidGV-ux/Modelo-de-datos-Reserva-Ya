# ReservaYa — guion del pitch (13 min + preguntas)

Este guion sigue la sustentación oficial, pero se cuenta como una conversación.
La participación está repartida: cada persona es dueña de bloques propios,
proporcionales, sin que nadie cargue el pitch completo.

El deck `index.html` tiene 18 diapositivas; la tecla **N** muestra la nota de
apoyo de cada una.

## Quién habla de qué (participación final)

| Persona | Bloques | Tiempo |
| --- | --- | --- |
| **David** | Portada, Diagnóstico, Formulación, Arquitectura (límite técnico), Equipo, Cierre | ~2:25 |
| **Daniel** | Propuesta, Producto real, Flujo de reserva, Cierre | ~2:30 |
| **Cesar** | Objetivos, Marco referencial, Concurrencia, Evidencia, Normativa, Evaluación | ~2:30 |
| **Fernando** | Arquitectura (WhatsApp), Anticipo y avisos, Cierre | ~1:35 |
| **Ginna** | Operación, Potencial, Cierre | ~1:38 |

> David abre y cierra con el hilo narrativo; Daniel, Ginna, Fernando y Cesar se
> turnan con bloques propios. Nadie lee una diapositiva y nadie tiene una sola
> diapositiva para sostener toda la idea.

---

## 1. Portada — David · 0:00–0:30 · diapositiva 1

> "Buenas tardes. Soy David, Scrum del equipo. Conmigo están Daniel, Ginna, Fernando y Cesar.
>
> Detrás de cada cita hay una persona esperando: un barbero que preparó su silla, un dueño que abrió temprano, un cliente que necesita ese servicio hoy.
>
> ReservaYa es un sistema web multi-tenant de reservas para pequeños negocios, y ya está funcionando con negocios reales."

## 2. Diagnóstico — David · 0:30–0:50 · diapositiva 2

> "El problema de agendar por varios canales: la agenda vive en una libreta, en una hoja de cálculo y en WhatsApp. Dos personas pueden ofrecer el mismo turno antes de actualizar la agenda. Y casi el 99% de las empresas en Colombia son micro, pequeñas y medianas; más del 90% en el mundo también. No es un caso raro: es la forma en que trabaja la mayoría. Y cuando falla, se pierde una persona que lo necesitaba."

## 3. Formulación — David · 0:50–1:10 · diapositiva 3

> "La pregunta fue: **¿cómo centralizar las reservas y evitar cruces de horario en los pequeños negocios de servicios por turno?**
>
> La respuesta: una plataforma web multi-tenant que centralice citas, anticipos y notificaciones, con verificación de disponibilidad en tiempo real. Que la cita viva en un solo lugar."

## 4. Objetivos — Cesar · 1:10–1:30 · diapositiva 4

> "Nos pusimos cuatro objetivos. Aislar los datos, para que cada negocio vea solo lo suyo. Prevenir solapamientos, con motor de disponibilidad en franjas de 15 minutos y pruebas simultáneas. Conectar los canales: WhatsApp con respaldo por correo. Y validar el anticipo: expiración y registro contable en sandbox, para que el hueco se libere si el pago no llega.

> Cuatro objetivos, una sola experiencia."

## 5. Propuesta — Daniel · 1:30–2:00 · diapositiva 5

> "¿A quién le sirve? A los dueños y profesionales que administran horarios y servicios. A los clientes que necesitan consultar, elegir y recibir confirmación. Y a los negocios por turno del casco urbano de Sogamoso.

> Empezar en Sogamoso no es limitar el producto: es probarlo donde podemos mirar al dueño a los ojos."

## 6. Marco referencial — Cesar · 2:00–2:20 · diapositiva 6

> "Calendly, Fresha, Booksy y Square ya ofrecen agendamiento digital. La sustentación los compara en orientación al negocio, uso de WhatsApp, pasarelas locales y condiciones comerciales.

> Nuestro ángulo: reunir agenda y verificación de disponibilidad en un mismo sistema, usar un canal que el cliente ya conoce y probar el flujo con negocios por turno de Sogamoso. La diferencia no es tener un calendario: es que el negocio pequeño pueda usarlo sin fricción."

## 7. Producto real — Daniel · 2:20–2:40 · diapositiva 7

> "Yo trabajo el frontend. Les muestro el producto real, no un dibujo.

> Esta es la puerta de entrada: la portada y el directorio. Cualquiera puede llegar, encontrar un negocio y entrar a su página. Y cada negocio tiene su espacio: nombre, color, servicios, profesionales.

> No construimos la web de una barbería. Construimos el lugar donde muchas pueden ser encontradas."

## 8. Flujo de reserva — Daniel · 2:40–3:00 · diapositiva 8

> "Cuando el cliente toca 'Reservar', le pedimos cuenta. No es para frenar: es para que la cita tenga dueño, para mostrarle su historial, cobrar el anticipo y avisarle después.

> Después viene el flujo: elegir servicio, profesional y horario; retener las franjas; pagar el anticipo en sandbox; y resolver: se confirma la cita o se liberan las franjas. El anticipo vence a los 15 minutos. O se confirma, o el hueco vuelve."

## 9. Arquitectura + WhatsApp — David + Fernando · 3:00–3:20 · diapositiva 9

**David:**
> "Por dentro, la arquitectura viene de la sustentación: portal Angular SSR, WhatsApp con Cloud API de Meta, API en Node, Express y Lambda, identidad con Keycloak y OpenID Connect, datos en MongoDB Atlas con `tenant_id`, y pagos y avisos con Wompi o PayU en sandbox y Resend.

> Es arquitectura hexagonal: las reglas del negocio se quedan en el núcleo."

**Fernando:**
> "Yo me encargo de WhatsApp. No es un sistema paralelo: el bot consulta la misma API, ayuda a reservar y dispara las notificaciones. Si el cliente no abre el correo, lo encontramos donde ya está. Y lo que le decimos no es un recordatorio suelto: es una cita confirmada."

## 10. Operación — Ginna · 3:20–3:35 · diapositiva 10

> "Ginna, infraestructura. Yo no quiero que esto solo funcione hoy en una presentación. Quiero que funcione el lunes a las 8, cuando el negocio abra.

> Está desplegado en la nube, con copias y secretos bien guardados. Cada cambio pasa por una puerta: compila, corre pruebas, revisa que no haya secretos colgados y solo entonces se publica. Nada depende de que una persona esté al frente con el portátil abierto."

## 11. Concurrencia — Cesar · 3:35–3:50 · diapositiva 11

> "La sustentación lo muestra con una cita de 9:00 a 10:00 y otra que intenta entrar a las 9:30. El índice único detecta el choque y la transacción revierte la solicitud completa.

> Dos personas, el mismo minuto: solo una se queda con la hora. La otra ve 'no disponible'."

## 12. Evidencia — Cesar · 3:50–4:05 · diapositiva 12

> "Y no lo decimos de palabra. Aquí se ve.

> En la pantalla real falta el tramo entre las 9:45 y las 11:00. La API lo devuelve marcado como ocupado. Ese hueco que no aparece es una doble reserva que no ocurrió. Eso es lo que queremos vender: tranquilidad."

## 13. Anticipo — Fernando · 4:05–4:20 · diapositiva 13

> "Yo tomo la parte del anticipo y los avisos.

> Se crea la sesión, el cliente paga, llega la confirmación y todo queda claro. Si el aviso se repite, no cobra dos veces. Si no se confirma a tiempo, la reserva expira y el hueco vuelve para alguien más.

> Cobrar no es solo ingresar dinero. Es respetar el tiempo del profesional que apartó ese espacio."

## 14. Marco normativo — Cesar · 4:20–4:35 · diapositiva 14

> "No es burocracia: es la letra pequeña que hace grande la confianza.

> Datos personales: informar el tratamiento y registrar el consentimiento cuando corresponde, según la Ley 1581. Anticipos: mostrar las condiciones de cancelación y devolución antes de continuar, según la Ley 1480. Acceso: identidad delegada y permisos por rol y negocio. Y trazabilidad: anticipo, comisión y saldo con rastro.

> Además, el portal se piensa con criterios de accesibilidad WCAG 2.2."

## 15. Evaluación — Cesar · 4:35–4:45 · diapositiva 15

> "¿Cómo sabremos si está funcionando? La sustentación define metas concretas.

> Cero cruces aceptados y 100% de rechazos a solicitudes sin tenant válido. Tiempo de respuesta P95 menor o igual a 2 segundos. Al menos 95% de avisos de WhatsApp en menos de un minuto, con respaldo por correo en menos de dos. 100% de conciliación de anticipos y liberación al expirar. Y un SUS de al menos 68.

> Son metas de evaluación, no resultados ya alcanzados. Pero ya hay evidencia: 37 de 37 pruebas de frontend y más de 32 de backend al cierre. Y estas capturas muestran validaciones reales: contraseñas débiles y textos con script rechazados antes de guardarse."

## 16. Equipo — David · 4:45–4:55 · diapositiva 16

> "Así nos repartimos el trabajo:

> Daniel hace que se vea fácil y se sienta propio. Ginna hace que funcione el lunes a las 8. Fernando llega donde el cliente ya está. Cesar convierte 'funciona' en evidencia. Y yo conecto las piezas: pagos, expiración, ritmo y cierre.

> Cinco personas, responsabilidades claras, una sola promesa."

## 17. Potencial — Ginna · 4:55–5:05 · diapositiva 17

> "No llamemos 'piloto' a algo que ya está en producción.

> El modelo está pensado para repetirse. Un negocio entra, pone su marca, su idioma y su moneda, y queda visible en un directorio.

> ReservaYa no solo les agenda citas: les da un escaparate, una forma de cobrar y un canal para que el cliente vuelva. Un tenant no es una página. Es una forma de llegar más lejos."

## 18. Cierre — round-robin + David · 5:05–5:50 · diapositiva 18

**Daniel:** "El cliente reserva en un minuto y sabe que su hora es suya."
**Ginna:** "El negocio abre y todo sigue en pie."
**Fernando:** "El aviso llega donde el cliente ya está."
**Cesar:** "Y hay evidencia de que funciona."

**David:**
> "ReservaYa no vende un calendario. Vende la certeza de que cada cita existe, está pagada y llega a la persona correcta.

> Detrás de esa certeza hay un negocio pequeño que puede seguir creciendo, y una persona que puede seguir confiando.

> Estamos listos para conectar el próximo negocio. Si quieren ver el flujo completo con un tenant real, lo hacemos ahora mismo."

---

## Preguntas que suelen salir

- **¿En qué se diferencia de Calendly o Booksy?** En el ángulo local: agenda y disponibilidad en el mismo sistema, WhatsApp como canal y pasarelas locales.
- **¿Qué pasa si dos personas reservan a la vez?** Gana una; la otra recibe un conflicto. La regla está en la base de datos.
- **¿Y si el pago falla?** La cita queda pendiente y expira a los 15 minutos. El hueco se libera.
- **¿Es para una sola barbería?** No. Cada negocio tiene su espacio con marca, catálogo, moneda e idioma.
- **¿Qué tiene que ver WhatsApp?** Es otra puerta de entrada a la misma API: el cliente reserva o recibe avisos donde ya está.
- **¿Es seguro?** Identidad con Keycloak, permisos por negocio, secretos fuera del código y revisiones automáticas antes de publicar.
- **¿Es un proyecto académico?** Empezó como proyecto de Ingeniería de Software, pero hoy está desplegado y con negocios reales. El foco ahora es crecer.
- **¿Cómo empieza un negocio nuevo?** Se crea su espacio, se cargan servicios y profesionales, se pone su marca y empieza a recibir reservas.

## Si hay solo 7 minutos

Saltar la diapositiva 3 (resumir en una frase), acortar la 10 y la 14 a una frase cada una, y dejar la 17 en dos líneas. Mantener enteras la 1, la 2, la 4, la 7, la 12 y la 18.

## Fuentes de la sustentación

- DANE (2024). Encuesta de Micronegocios (EMICRON) 2023.
- Sarmiento Suárez et al. (2024). Digitalización de las MiPymes en Colombia.
- Hernández-Sampieri y Mendoza (2018). Metodología de la investigación.
- Brooke (1996). System Usability Scale.
- Cockburn y Garrido de Paz (2024). Hexagonal Architecture Explained.
- Kleppmann (2017). Designing Data-Intensive Applications.
- MongoDB (s.f.). FAQ de concurrencia.
- ISO/IEC 25010:2023 y W3C (2023). WCAG 2.2.
- Confecámaras / DANE e IFC – Banco Mundial para las cifras de contexto.
