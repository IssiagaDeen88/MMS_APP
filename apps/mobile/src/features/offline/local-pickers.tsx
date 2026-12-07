import { formatGnf } from "@micka/shared";
import { useQuery } from "@tanstack/react-query";
import { UserRound, Wrench } from "lucide-react-native";
import { useEffect, useState } from "react";
import { FlatList } from "react-native";
import { ListRow, ListState, SearchBar } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { searchLocalCustomers, searchLocalServices, type LocalCustomer, type LocalService } from "./local-copy";

/** Choix dans la copie locale du téléphone (hors connexion) : client, service. */

export function LocalCustomerSheet({
  visible,
  title,
  noneLabel,
  noneHint,
  onClose,
  onPick,
}: {
  visible: boolean;
  title: string;
  noneLabel: string;
  noneHint: string;
  onClose: () => void;
  onPick: (c: LocalCustomer | null) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 200);
  const results = useQuery({ queryKey: ["local", "customers", q], queryFn: () => searchLocalCustomers(q, 50), enabled: visible, networkMode: "always" });
  useEffect(() => {
    if (visible) setText("");
  }, [visible]);
  return (
    <Sheet visible={visible} title={title} onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom ou téléphone" />
      <FlatList
        data={results.data ?? []}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        ListHeaderComponent={<ListRow title={noneLabel} subtitle={noneHint} onPress={() => onPick(null)} />}
        ListHeaderComponentStyle={{ marginBottom: space(2) }}
        renderItem={({ item: c }) => <ListRow title={c.name} subtitle={c.phone} onPress={() => onPick(c)} />}
        ListEmptyComponent={<ListState loading={results.isLoading} error={null} icon={UserRound} empty="Aucun client dans la copie locale." />}
      />
    </Sheet>
  );
}

export function LocalServiceSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (s: LocalService) => void }) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 200);
  const results = useQuery({ queryKey: ["local", "services", q], queryFn: () => searchLocalServices(q, 100), enabled: visible, networkMode: "always" });
  useEffect(() => {
    if (visible) setText("");
  }, [visible]);
  return (
    <Sheet visible={visible} title="Service demandé" onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom du service" />
      <FlatList
        data={results.data ?? []}
        keyExtractor={(s) => s.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        renderItem={({ item: s }) => <ListRow title={s.name} subtitle={s.category} right={formatGnf(s.price)} onPress={() => onPick(s)} />}
        ListEmptyComponent={<ListState loading={results.isLoading} error={null} icon={Wrench} empty={q ? `Aucun service pour « ${q} » dans la copie locale.` : "Aucun service dans la copie locale."} />}
      />
    </Sheet>
  );
}
