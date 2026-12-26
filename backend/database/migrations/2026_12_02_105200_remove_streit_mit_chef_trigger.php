<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private string $oldLabel = 'Streit mit Chef';

    public function up(): void
    {
        $oldLower = mb_strtolower($this->oldLabel);

        DB::table('seizure_custom_options')
            ->where('kind', 'trigger')
            ->whereRaw('LOWER(label) = ?', [$oldLower])
            ->delete();

        $seizures = DB::table('seizures')->get(['id', 'triggers', 'custom_triggers']);

        foreach ($seizures as $seizure) {
            $updates = [];
            $triggers = is_string($seizure->triggers)
                ? json_decode($seizure->triggers, true)
                : $seizure->triggers;

            if (is_array($triggers)) {
                $mapped = [];
                foreach ($triggers as $label) {
                    if (!is_string($label)) {
                        continue;
                    }
                    if (mb_strtolower(trim($label)) === $oldLower) {
                        continue;
                    }
                    if (!in_array($label, $mapped, true)) {
                        $mapped[] = $label;
                    }
                }
                if ($mapped !== $triggers) {
                    $updates['triggers'] = json_encode(array_values($mapped));
                }
            }

            if (is_string($seizure->custom_triggers) && $seizure->custom_triggers !== '') {
                $parts = array_values(array_filter(
                    array_map('trim', explode(',', $seizure->custom_triggers)),
                    fn (string $part) => $part !== '' && mb_strtolower($part) !== $oldLower
                ));
                $replaced = implode(', ', $parts);
                if ($replaced !== $seizure->custom_triggers) {
                    $updates['custom_triggers'] = $replaced !== '' ? $replaced : null;
                }
            }

            if ($updates !== []) {
                DB::table('seizures')->where('id', $seizure->id)->update($updates);
            }
        }
    }

    public function down(): void
    {
        // Entfernte Test-Auslöser werden nicht wiederhergestellt.
    }
};
