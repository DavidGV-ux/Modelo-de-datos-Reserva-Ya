# ReservaYa — guion del pitch (14 min + preguntas)

Este guion sigue la estructura de la sustentación oficial (diagnóstico,
formulación, objetivos, propuesta, marco referencial, arquitectura,
concurrencia, flujo, marco normativo y evaluación), pero la cuenta como una
conversación: primero la persona, después la tecnología.

El deck `index.html` tiene 18 diapositivas. La tecla **N** muestra la nota de
apoyo de cada una.

## Quién habla de qué

| Persona | Momento suyo | En una frase |
| --- | --- | --- |
| **David** | Abre, diagnostica, formula, propone, explica concurrencia, anticipo, potencial y cierra. | "Conecto las piezas y mantengo la promesa." |
| **Daniel** | Producto real y flujo de reserva. | "Hago que se vea fácil y se sienta propio." |
| **Ginna** | Operación. | "Hago que funcione el lunes a las 8." |
| **Fernando** | WhatsApp y avisos. | "Llego donde el cliente ya está." |
| **Cesar** | Marco normativo, evaluación y evidencia. | "Hago que 'funciona' se pueda demostrar." |

> David abre y cierra. Los otros cuatro entran una vez cada uno con una idea suya.
> Nadie lee una diapositiva.

---

## 1. Portada — David · 0:00–0:55 · diapositiva 1

> "Buenas tardes. Soy David, Scrum del equipo. Conmigo están Daniel, Ginna,
> Fernando y Cesar.
>
> Quiero empezar por algo que casi nunca sale en una presentación: **detrás de
> cada cita hay una persona esperando**. Un barbero que preparó su silla. Un
> dueño que abrió temprano. Un cliente que necesita ese servicio hoy.
>
> ReservaYa es un sistema web multi-tenant de reservas para pequeños negocios.
> Pero, en el fondo, existe para que esa cita no se pierda en un chat. Ya está
> funcionando con negocios reales."

## 2. Diagnóstico — David · 0:55–2:15 · diapositiva 2

> "Empecemos por el diagnóstico de la sustentación: **el problema de agendar
> por varios canales**.
>
> Cuando cada canal lleva su propio registro, confirmar un turno exige conciliar
> información a mano. La agenda está en una libreta, en una hoja de cálculo y en
> WhatsApp. El dueño responde mientras atiende. Una cita confirmada puede quedar
> vacía. Y dos personas pueden ofrecer el mismo turno antes de actualizar la
> agenda.
>
> Esto no le pasa a un negocio raro. Casi el **99% de las empresas en Colombia**
> son micro, pequeñas y medianas. De ahí sale cerca de **dos de cada tres
> empleos**. En el mundo, **más del 90% de las empresas** también son pequeñas.
>
> O sea: no estamos hablando de un caso de estudio. Estamos hablando de la forma
> en que trabaja la mayoría. Y cuando falla, no se pierde un clic: **se pierde
> una persona que lo necesitaba.**"

*Fuente: DANE (EMICRON 2023), Sarmiento Suárez et al. (2024), Confecámaras e IFC.*

## 3. Formulación — David · 2:15–3:00 · diapositiva 3

> "De ahí salió nuestra pregunta: **¿cómo centralizar las reservas y evitar
> cruces de horario en los pequeños negocios de servicios por turno?**
>
> La respuesta que nos dimos fue una plataforma web multi-tenant que centralice
> las citas, los anticipos y las notificaciones, con verificación de
> disponibilidad en tiempo real.
>
> Dicho de forma simple: **que la cita viva en un solo lugar**. Y que ese lugar
> sea confiable para el dueño, claro para el cliente y capaz de crecer con el
> negocio."

## 4. Objetivos — David · 3:00–3:45 · diapositiva 4

> "Para lograrlo nos pusimos cuatro objetivos.
>
> Uno: **aislar los datos**. Cada negocio con su mundo, con identidad delegada
> mediante OpenID Connect.
>
> Dos: **prevenir solapamientos**. Motor de disponibilidad en franjas de 15
> minutos y pruebas con reservas simultáneas.
>
> Tres: **conectar los canales**. WhatsApp con respaldo por correo para agendar
> y notificar.
>
> Cuatro: **validar el anticipo**. Expiración y registro contable en sandbox,
> para que el hueco se libere si el pago no llega.
>
> Cuatro objetivos, una sola experiencia."

## 5. Propuesta — David · 3:45–4:30 · diapositiva 5

> "¿A quién le sirve? A los dueños y profesionales que administran horarios y
> servicios. A los clientes que necesitan consultar, elegir y recibir
> confirmación. Y a los negocios por turno del casco urbano de Sogamoso:
> barberías, peluquerías, spas, consultorios.
>
> Empezar en Sogamoso no es limitar el producto. Es probarlo donde podemos mirar
> a los ojos al dueño y entender su día.
>
> Lo que probamos es concreto: agenda compartida e información aislada por
> negocio, portal web y canal conversacional, notificaciones de respaldo y
> anticipos en un entorno de pruebas."

## 6. Marco referencial — David · 4:30–5:10 · diapositiva 6

> "No inventamos la rueda. Calendly, Fresha, Booksy y Square Appointments ya
> ofrecen distintas modalidades de agendamiento digital. La sustentación los
> compara en orientación al negocio, uso de WhatsApp, pasarelas locales y
> condiciones comerciales.
>
> Nuestro ángulo es otro: reunir agenda y verificación de disponibilidad en un
> mismo sistema, usar un canal que el cliente ya conoce y probar el flujo con
> negocios por turno de Sogamoso.
>
> La diferencia no es tener un calendario. **Es que el negocio pequeño pueda
> usarlo sin fricción.**"

## 7. Producto real — Daniel · 5:10–6:00 · diapositiva 7

> "Yo trabajo el frontend. Les muestro el producto real, no un dibujo.
>
> Esta es la puerta de entrada: la portada y el directorio. Cualquiera puede
> llegar, encontrar un negocio y entrar a su página.
>
> Y cada negocio tiene su espacio: su nombre, su color, sus servicios, sus
> profesionales. No es una ficha genérica. Es una vitrina que el dueño puede
> llamar suya.
>
> Eso es importante: no construimos la web de una barbería. Construimos el lugar
> donde muchas pueden ser encontradas."

*Acción: capturas 01, 02, 03 y 04. Clic para ampliar.*

## 8. Flujo de reserva — Daniel · 6:00–6:50 · diapositiva 8

> "Cuando el cliente toca 'Reservar', le pedimos cuenta. No es para poner
> frenos: es para que la cita tenga dueño, para mostrarle su historial, cobrar
> el anticipo y avisarle después.
>
> Si no tenía sesión, elige entre entrar o registrarse. Cuando termina, vuelve
> exactamente al punto donde se quedó.
>
> Después viene el flujo de la sustentación: **elegir** servicio, profesional y
> horario; **retener** las franjas; pagar el **anticipo** en sandbox; y
> **resolver**: se confirma la cita o se liberan las franjas.
>
> El anticipo vence a los 15 minutos. O se confirma, o el hueco vuelve."

## 9. Arquitectura — David + Fernando · 6:50–7:40 · diapositiva 9

**David:**

> "Por dentro, la arquitectura también viene de la sustentación: portal web en
> Angular SSR; WhatsApp con Cloud API de Meta; API de reservas en Node, Express
> y Lambda; identidad con Keycloak y OpenID Connect; datos en MongoDB Atlas con
> `tenant_id`; pagos y avisos con Wompi o PayU en sandbox y Resend.
>
> Es arquitectura hexagonal: **las reglas del negocio se quedan en el núcleo**,
> no amarradas a un proveedor."

**Fernando:**

> "Yo me encargo de WhatsApp. No es un sistema paralelo: el bot consulta la misma
> API, ayuda a reservar y dispara las notificaciones. Si el cliente no abre el
> correo, lo encontramos donde ya está.
>
> Y lo que le decimos no es un recordatorio suelto: es una cita confirmada."

## 10. Operación — Ginna · 7:40–8:20 · diapositiva 10

> "Ginna, infraestructura. Yo no quiero que esto solo funcione hoy en una
> presentación. Quiero que funcione el lunes a las 8, cuando el negocio abra.
>
> Está desplegado en la nube, con copias y secretos bien guardados. Cada cambio
> pasa por una puerta: compila, corre pruebas, revisa que no haya secretos
> colgados y solo después se publica.
>
> Nada depende de que una persona esté al frente con el portátil abierto. Eso
> también es cuidar al cliente."

## 11. Concurrencia — David · 8:20–9:00 · diapositiva 11

> "Acá está una de las promesas que más cuesta cumplir en la vida real.
>
> La sustentación lo muestra con una cita de 9:00 a 10:00 y otra que intenta
> entrar a las 9:30. El índice único detecta el choque y la transacción revierte
> la solicitud completa.
>
> Dos personas, el mismo minuto: solo una se queda con la hora. La otra ve 'no
> disponible'. No hay discusión, no hay mensaje cruzado, no hay 'ay, pensé que
> sí'.
>
> La agenda deja de ser una conversación y pasa a ser una regla."

## 12. Evidencia — David · 9:00–9:35 · diapositiva 12

> "Y no lo digo de palabra. Aquí se ve.
>
> En la pantalla real falta el tramo entre las 9:45 y las 11:00. La API lo
> devuelve marcado como ocupado. Y en el código está la razón: una regla única
> y un aviso de conflicto cuando alguien intenta tomar lo que ya está tomado.
>
> Ese hueco que no aparece es una doble reserva que no ocurrió. Eso es lo que
> queremos vender: tranquilidad."

*Acción: mostrar las tres capturas. Si alguien quiere leer el código, clic para ampliar.*

## 13. Anticipo — David · 9:35–10:15 · diapositiva 13

> "El anticipo es la otra parte del acuerdo.
>
> Se crea la sesión, el cliente paga, llega la confirmación y todo queda claro.
> Si el aviso se repite, no cobra dos veces. Si no se confirma a tiempo, la
> reserva expira y el hueco vuelve para alguien más.
>
> Cobrar no es solo ingresar dinero. Es respetar el tiempo del profesional que
> apartó ese espacio."

## 14. Marco normativo — Cesar · 10:15–10:55 · diapositiva 14

> "Yo tomo la parte normativa. No es burocracia: es la letra pequeña que hace
> grande la confianza.
>
> Datos personales: informar el tratamiento y registrar el consentimiento cuando
> corresponde, según la Ley 1581. Anticipos: mostrar las condiciones de
> cancelación y devolución antes de continuar, según la Ley 1480. Acceso:
> identidad delegada y permisos por rol y negocio. Y trazabilidad: anticipo,
> comisión y saldo con rastro.
>
> Además, el portal se piensa con criterios de accesibilidad WCAG 2.2. Porque un
> negocio pequeño también atiende a personas con distintas capacidades."

## 15. Evaluación — Cesar · 10:55–11:40 · diapositiva 15

> "¿Cómo sabremos si está funcionando? La sustentación define metas concretas.
>
> Cero cruces aceptados y 100% de rechazos a solicitudes sin tenant válido.
> Tiempo de respuesta P95 menor o igual a 2 segundos. Al menos 95% de avisos de
> WhatsApp en menos de un minuto, con respaldo por correo en menos de dos. 100%
> de conciliación de anticipos y liberación al expirar. Y un SUS de al menos 68
> en usabilidad.
>
> Son metas de evaluación, no resultados ya alcanzados. Pero ya hay evidencia:
> 37 de 37 pruebas de frontend y más de 32 de backend al cierre. Y estas
> capturas muestran validaciones reales: contraseñas débiles y textos con script
> rechazados antes de guardarse."

## 16. Equipo — David · 11:40–12:10 · diapositiva 16

> "Así nos repartimos el trabajo:
>
> Daniel hace que se vea fácil y se sienta propio. Ginna hace que funcione el
> lunes a las 8. Fernando llega donde el cliente ya está. Cesar convierte
> 'funciona' en evidencia. Y yo conecto las piezas: pagos, expiración, ritmo y
> cierre.
>
> Cinco personas, responsabilidades claras, una sola promesa."

## 17. Potencial — David · 12:10–13:00 · diapositiva 17

> "No llamemos 'piloto' a algo que ya está en producción.
>
> El modelo está pensado para repetirse. Un negocio entra, pone su marca, su
> idioma y su moneda, y queda visible en un directorio. Hoy hay negocios en
> Colombia. La misma idea cabe en cualquier ciudad y en cualquier oficio con
> turnos.
>
> Fíjense en el número otra vez: más del 90% de las empresas del mundo son
> pequeñas, y concentran cerca del 70% del empleo. Ese es el mercado.
>
> ReservaYa no solo les agenda citas: les da un escaparate, una forma de cobrar
> y un canal para que el cliente vuelva. **Un tenant no es una página. Es una
> forma de llegar más lejos.**"

## 18. Cierre — round-robin + David · 13:00–14:10 · diapositiva 18

**Daniel:** "El cliente reserva en un minuto y sabe que su hora es suya."
**Ginna:** "El negocio abre y todo sigue en pie."
**Fernando:** "El aviso llega donde el cliente ya está."
**Cesar:** "Y hay evidencia de que funciona."

**David:**

> "ReservaYa no vende un calendario. Vende la certeza de que cada cita existe,
> está pagada y llega a la persona correcta.
>
> Detrás de esa certeza hay un negocio pequeño que puede seguir creciendo, y una
> persona que puede seguir confiando.
>
> Estamos listos para conectar el próximo negocio. Si quieren ver el flujo
> completo con un tenant real, lo hacemos ahora mismo."

---

## Preguntas que suelen salir

- **¿En qué se diferencia de Calendly o Booksy?** En el ángulo local: agenda y
  disponibilidad en el mismo sistema, WhatsApp como canal y pasarelas locales.
- **¿Qué pasa si dos personas reservan a la vez?** Gana una; la otra recibe un
  conflicto. La regla está en la base de datos.
- **¿Y si el pago falla?** La cita queda pendiente y expira a los 15 minutos. El
  hueco se libera.
- **¿Es para una sola barbería?** No. Cada negocio tiene su espacio con marca,
  catálogo, moneda e idioma.
- **¿Qué tiene que ver WhatsApp?** Es otra puerta de entrada a la misma API: el
  cliente reserva o recibe avisos donde ya está.
- **¿Es seguro?** Identidad con Keycloak, permisos por negocio, secretos fuera
  del código y revisiones automáticas antes de publicar.
- **¿Es un proyecto académico?** Empezó como proyecto de Ingeniería de Software,
  pero hoy está desplegado y con negocios reales. El foco ahora es crecer.
- **¿Cómo empieza un negocio nuevo?** Se crea su espacio, se cargan servicios y
  profesionales, se pone su marca y empieza a recibir reservas.

## Si hay solo 7 minutos

Saltar la diapositiva 3 (resumir en una frase), acortar la 10 y la 14 a una
frase cada una, y dejar la 17 en dos líneas. Mantener enteras la 1, la 2, la 4,
la 7, la 12 y la 18.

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
