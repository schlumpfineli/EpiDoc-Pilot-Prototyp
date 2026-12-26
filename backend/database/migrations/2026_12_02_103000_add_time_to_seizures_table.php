<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seizures', function (Blueprint $table) {
            $table->string('time', 5)->nullable()->after('date');
        });
    }

    public function down(): void
    {
        Schema::table('seizures', function (Blueprint $table) {
            $table->dropColumn('time');
        });
    }
};
