import nodemailer from "nodemailer";
import {
  buildContractInviteEmailHtml,
  buildContractSignedEmailHtml,
  buildOrderReceiptEmailHtml,
  ContractEmailMeta,
  escapeHtml,
} from "@/lib/email-templates";

type MiamSignMailboxCategory = "commercial" | "billing" | "support" | "system";

const RESERVED_INBOUND_EMAIL = "contacto@miam.com.pe";
const DEFAULT_NOTIFY_EMAIL = "jmberrocale@gmail.com";

const MAILBOX_CATALOG: Record<
  MiamSignMailboxCategory,
  {
    userEnv: string;
    passEnv: string;
    defaultAddress: string;
    fromName: string;
    replyTo: string;
  }
> = {
  commercial: {
    userEnv: "EMAIL_INFO_USER",
    passEnv: "EMAIL_INFO_PASS",
    defaultAddress: "info@miam.com.pe",
    fromName: "MiamSign · Contratos MIAM",
    replyTo: "info@miam.com.pe",
  },
  billing: {
    userEnv: "EMAIL_FACTURACION_USER",
    passEnv: "EMAIL_FACTURACION_PASS",
    defaultAddress: "facturacion@miam.com.pe",
    fromName: "MIAM · Pagos y Facturación",
    replyTo: "soporte@miam.com.pe",
  },
  support: {
    userEnv: "EMAIL_SOPORTE_USER",
    passEnv: "EMAIL_SOPORTE_PASS",
    defaultAddress: "soporte@miam.com.pe",
    fromName: "MIAM · Soporte",
    replyTo: "soporte@miam.com.pe",
  },
  system: {
    userEnv: "EMAIL_NOREPLY_USER",
    passEnv: "EMAIL_NOREPLY_PASS",
    defaultAddress: "noreply@miam.com.pe",
    fromName: "MiamSign · Notificaciones (No responder)",
    replyTo: RESERVED_INBOUND_EMAIL,
  },
};

function cleanEnv(raw?: string): string {
  const v = (raw || "").trim();
  if (!v || v === "[SENSITIVE]" || /^<.*>$/.test(v)) return "";
  return v;
}

function resolveMailbox(category: MiamSignMailboxCategory) {
  const host = cleanEnv(process.env.EMAIL_HOST) || "a0090610.ferozo.com";
  const rawPort = parseInt(cleanEnv(process.env.EMAIL_PORT) || "465", 10);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 465;

  const spec = MAILBOX_CATALOG[category];
  const fallbackUserRaw = cleanEnv(process.env.EMAIL_USER) || "noreply@miam.com.pe";
  const fallbackUser =
    fallbackUserRaw.toLowerCase() === RESERVED_INBOUND_EMAIL
      ? "noreply@miam.com.pe"
      : fallbackUserRaw;
  const fallbackPass = cleanEnv(process.env.EMAIL_PASS);

  const rawUser = cleanEnv(process.env[spec.userEnv]) || spec.defaultAddress;
  const user =
    rawUser.toLowerCase() === RESERVED_INBOUND_EMAIL ? spec.defaultAddress : rawUser;
  const pass = cleanEnv(process.env[spec.passEnv]) || fallbackPass;

  if (!host || !user || !pass) {
    throw new Error(
      `Configuración SMTP incompleta para ${category} (${user}). Define EMAIL_HOST y credenciales en Vercel.`
    );
  }

  return {
    host,
    port,
    user,
    pass,
    fromName: spec.fromName,
    replyTo: spec.replyTo,
  };
}

function createTransporterFor(category: MiamSignMailboxCategory) {
  const mb = resolveMailbox(category);
  return {
    mailbox: mb,
    transporter: nodemailer.createTransport({
      host: mb.host,
      port: mb.port,
      secure: mb.port === 465,
      auth: { user: mb.user, pass: mb.pass },
      tls: { rejectUnauthorized: false },
    }),
  };
}

export const sendContractEmail = async (
  clientName: string,
  clientEmail: string,
  contractTitle: string,
  contractUrl: string,
  meta?: ContractEmailMeta
) => {
  const htmlContent = buildContractInviteEmailHtml({
    clientName,
    contractTitle,
    contractUrl,
    ...meta,
  });

  try {
    const { mailbox, transporter } = createTransporterFor("commercial");
    const info = await transporter.sendMail({
      from: `"${mailbox.fromName}" <${mailbox.user}>`,
      replyTo: mailbox.replyTo,
      to: clientEmail,
      subject: `Firma Requerida: ${contractTitle} — MIAM`,
      html: htmlContent,
    });
    console.log("Contract email sent via", mailbox.user, info.messageId);
    return true;
  } catch (error) {
    console.error("Error sending contract email:", error);
    return false;
  }
};

export const sendSignedConfirmationEmail = async (
  clientName: string,
  clientEmail: string,
  contractTitle: string,
  contractUrl: string,
  signedAt: Date,
  clientIp: string,
  meta?: ContractEmailMeta
) => {
  const safeName = escapeHtml(clientName);
  const safeEmail = escapeHtml(clientEmail);
  const safeTitle = escapeHtml(contractTitle);
  const safeUrl = escapeHtml(contractUrl);
  const safeIp = escapeHtml(clientIp);
  const formattedDate = new Date(signedAt).toLocaleString("es-PE", {
    dateStyle: "long",
    timeStyle: "medium",
    timeZone: "America/Lima",
  });

  const htmlContent = buildContractSignedEmailHtml({
    clientName,
    contractTitle,
    contractUrl,
    signedAt,
    clientIp,
    ...meta,
  });

  try {
    const commercial = createTransporterFor("commercial");
    await commercial.transporter.sendMail({
      from: `"${commercial.mailbox.fromName}" <${commercial.mailbox.user}>`,
      replyTo: "soporte@miam.com.pe",
      to: clientEmail,
      subject: `Contrato Firmado y PDF A4 Listo: ${contractTitle} — MIAM`,
      html: htmlContent,
    });

    const system = createTransporterFor("system");
    const rawAdminTarget = cleanEnv(process.env.MIAMSIGN_NOTIFY_EMAIL) || DEFAULT_NOTIFY_EMAIL;
    const adminTarget =
      rawAdminTarget.toLowerCase() === RESERVED_INBOUND_EMAIL
        ? DEFAULT_NOTIFY_EMAIL
        : rawAdminTarget;

    await system.transporter.sendMail({
      from: `"${system.mailbox.fromName}" <${system.mailbox.user}>`,
      replyTo: "soporte@miam.com.pe",
      to: adminTarget,
      subject: `[CONTRATO FIRMADO] ${clientName} — ${contractTitle}`,
      html: `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background-color:#EEF2F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #CBD5E1;border-radius:14px;overflow:hidden;">
    <tr><td bgcolor="#059669" height="5" style="background:#059669;height:5px;line-height:5px;font-size:1px;">&nbsp;</td></tr>
    <tr>
      <td bgcolor="#0B132B" style="background:#0B132B;padding:20px 26px;color:#FFFFFF;">
        <span style="display:inline-block;background:#064E3B;color:#A7F3D0;font-size:10.5px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:4px 10px;border-radius:6px;">Contrato Firmado A4</span>
        <h2 style="margin:12px 0 0 0;font-size:20px;font-weight:800;color:#FFFFFF;">${safeTitle}</h2>
      </td>
    </tr>
    <tr>
      <td style="padding:22px 26px;">
        <p style="margin:0 0 14px 0;font-size:14px;color:#334155;">El cliente completó la firma electrónica en MiamSign.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:18px;">
          <tr><td width="35%" style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:12.5px;font-weight:700;color:#64748B;">Cliente</td><td style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:13.5px;font-weight:600;color:#0F172A;">${safeName} (${safeEmail})</td></tr>
          <tr><td width="35%" style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:12.5px;font-weight:700;color:#64748B;">Fecha y Hora</td><td style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:13.5px;color:#0F172A;">${escapeHtml(formattedDate)}</td></tr>
          <tr><td width="35%" style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:12.5px;font-weight:700;color:#64748B;">IP Registrada</td><td style="padding:9px 12px;border-top:1px solid #F1F5F9;font-size:13.5px;font-family:'Courier New',monospace;color:#0F172A;">${safeIp}</td></tr>
        </table>
        <a href="${safeUrl}" style="display:inline-block;background:#0B132B;color:#FFFFFF;padding:11px 20px;text-decoration:none;border-radius:8px;font-weight:800;font-size:13.5px;">Ver Contrato Firmado (A4) &rarr;</a>
      </td>
    </tr>
  </table>
</body></html>`,
    });

    return true;
  } catch (error) {
    console.error("Error sending confirmation email:", error);
    return false;
  }
};

export const sendOrderReceiptEmail = async (params: {
  clientName: string;
  clientEmail: string;
  orderCode: string;
  serviceName: string;
  paidAmountLabel: string;
  balanceLabel: string;
  paymentMethod: string;
  sunatType: string;
  portalUrl: string;
  contractUrl: string;
  portalPasswordHint: string;
}) => {
  const htmlContent = buildOrderReceiptEmailHtml({
    clientName: params.clientName,
    clientEmail: params.clientEmail,
    orderCode: params.orderCode,
    serviceName: params.serviceName,
    paidAmountLabel: params.paidAmountLabel,
    balanceLabel: params.balanceLabel,
    paymentMethod: params.paymentMethod,
    sunatType: params.sunatType,
    portalUrl: params.portalUrl,
    portalPasswordHint: params.portalPasswordHint,
  });

  try {
    const { mailbox, transporter } = createTransporterFor("billing");
    await transporter.sendMail({
      from: `"${mailbox.fromName}" <${mailbox.user}>`,
      replyTo: mailbox.replyTo,
      to: params.clientEmail,
      subject: `Comprobante de Orden ${params.orderCode} y Acceso a tu Portal — MIAM`,
      html: htmlContent,
    });
    return true;
  } catch (error) {
    console.error("Error sending order receipt email:", error);
    return false;
  }
};
