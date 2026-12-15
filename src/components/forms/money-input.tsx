// Campo de valor em reais no formato brasileiro (000.000,00). Digita-se só números: eles
// entram pelos centavos, como em app de banco. O valor guardado é o número com ponto
// ("1234.56"), como antes, para não mudar nada nos cálculos.
import type { InputHTMLAttributes } from "react";
import { formatarMoeda, lerMoeda } from "@/lib/moeda";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: string | number | null | undefined;
  onChange: (valor: string) => void;
  /** Aceita valor negativo (restituição): basta digitar "-". */
  permitirNegativo?: boolean;
};

export function MoneyInput({ value, onChange, permitirNegativo, placeholder, ...rest }: Props) {
  const mostrado =
    value === "-0.00" ? "-0,00" : formatarMoeda(value === "" || value == null ? "" : value);
  return (
    <input
      {...rest}
      type="text"
      inputMode={permitirNegativo ? "text" : "decimal"}
      value={mostrado}
      placeholder={placeholder ?? "0,00"}
      onChange={(e) => {
        const t = e.target.value;
        // Apagar o "-" de um valor negativo volta para positivo.
        const neg = permitirNegativo && t.includes("-");
        onChange(lerMoeda(t, !!neg));
      }}
      onFocus={(e) => {
        const el = e.currentTarget;
        requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
      }}
    />
  );
}
