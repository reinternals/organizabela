import { useState } from 'react';
import { View } from 'react-native';

import { CATEGORY_COLORS } from '@/domain/user/defaults';
import type { Category } from '@/domain/types';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, Chip, Row, Screen, TextField, ToggleRow } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { spacing } from '@/presentation/theme/tokens';

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {CATEGORY_COLORS.map((c) => (
        <Chip key={c} label={c === value ? '✓' : ' '} color={c} selected onPress={() => onChange(c)} />
      ))}
    </View>
  );
}

function CategoryEditor({ category }: { category: Category }) {
  const { run } = useMutation();
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const dirty = name !== category.name || color !== category.color;
  const save = (isActive = category.isActive) => run((s) => s.profile.updateCategory(category.id, { name, color, icon: category.icon, isActive }));
  return (
    <Card style={{ opacity: category.isActive ? 1 : 0.7 }}>
      <TextField label="Nome" value={name} onChangeText={setName} maxLength={40} />
      <ColorPicker value={color} onChange={setColor} />
      <ToggleRow label="Ativa" description="Categorias inativas somem das listas, mas o histórico é mantido." value={category.isActive} onChange={(v) => save(v)} />
      {dirty ? <Button label="Salvar" small onPress={() => save()} /> : null}
    </Card>
  );
}

/** Categorias (spec §6.1): criar, renomear, colorir e desativar. */
export default function Categories() {
  const { data, error, loading, reload } = useQuery((s) => s.profile.listCategories(true));
  const { run, running } = useMutation();
  const [name, setName] = useState('');
  const [color, setColor] = useState(CATEGORY_COLORS[0]!);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;

  return (
    <Screen edges={['bottom']}>
      <Card tone="pink">
        <AppText variant="subtitle">Nova categoria</AppText>
        <TextField label="Nome" value={name} onChangeText={setName} placeholder="Ex.: Casa" maxLength={40} />
        <ColorPicker value={color} onChange={setColor} />
        <Row>
          <Button
            label="Criar"
            icon="add"
            small
            loading={running}
            onPress={async () => {
              const ok = await run((s) => s.profile.createCategory({ name, color }));
              if (ok) setName('');
            }}
          />
        </Row>
      </Card>
      {data?.map((c) => <CategoryEditor key={`${c.id}-${c.updatedAt}`} category={c} />)}
    </Screen>
  );
}
