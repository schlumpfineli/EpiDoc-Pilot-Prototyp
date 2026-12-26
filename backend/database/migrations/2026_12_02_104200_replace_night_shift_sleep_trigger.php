<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private string $oldLabel = 'Zu wenig Schlaf wegen Nachtdienst';
    private string $newLabel = 'Schlafmangel';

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
                    $next = mb_strtolower(trim($label)) === $oldLower ? $this->newLabel : $label;
                    if (!in_array($next, $mapped, true)) {
                        $mapped[] = $next;
                    }
                }
                if ($mapped !== $triggers) {
                    $updates['triggers'] = json_encode(array_values($mapped));
                }
            }

            if (is_string($seizure->custom_triggers) && $seizure->custom_triggers !== '') {
                $replaced = preg_replace(
                    '/zu wenig schlaf wegen nachtdienst/iu',
                    $this->newLabel,
                    $seizure->custom_triggers
                );
                if (is_string($replaced) && $replaced !== $seizure->custom_triggers) {
                    $updates['custom_triggers'] = $replaced;
                }
            }

            if ($updates !== []) {
                DB::table('seizures')->where('id', $seizure->id)->update($updates);
            }
        }
    }

    public function down(): void
    {
        // Die Umbenennung ist nicht umkehrbar, weil der alte Freitext nicht mehr benötigt wird.
    }
};
