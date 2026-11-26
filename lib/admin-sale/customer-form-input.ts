export function onlyDigits(value: string, max = 99): string {
  return value.replace(/\D/g, "").slice(0, max);
}

/**
 * Telefone brasileiro com DDD (10 ou 11 dígitos).
 * Descarta o código do país quando o valor colado começa com 55 e ainda
 * sobra um número completo — típico de copiar do WhatsApp (`+55 62 98189-5559`).
 * Um DDD 55 digitado sozinho (11 dígitos) permanece.
 */
export function phoneDigits(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 11);
}

/** Conversa no WhatsApp a partir de um telefone brasileiro com DDD. */
export function whatsappChatUrl(phone: string): string | null {
  const digits = phoneDigits(phone);
  if (digits.length < 10) return null;
  return `https://wa.me/55${digits}`;
}

export function cepMask(digits: string): string {
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function phoneFmt(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function cpfFmt(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export type CepLookupAddress = {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
};

export async function lookupAddressByCep(
  digits: string
): Promise<{ ok: true; address: CepLookupAddress } | { ok: false; error: string }> {
  if (digits.length !== 8) {
    return { ok: false, error: "CEP inválido." };
  }

  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
    const data = (await res.json()) as {
      erro?: boolean;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };

    if (data.erro) {
      return { ok: false, error: "CEP não encontrado." };
    }

    return {
      ok: true,
      address: {
        street: data.logradouro ?? "",
        neighborhood: data.bairro ?? "",
        city: data.localidade ?? "",
        state: data.uf ?? "",
      },
    };
  } catch {
    return { ok: false, error: "Erro ao buscar CEP." };
  }
}
