<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Project;
use App\Models\User;
use App\Support\WorkWeek;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/** The daily report of a contract engineer: what was done, photos, and the attendance of their own workers. */
class SiteReportsTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';

    private const REASON = ['reason' => 'Written on the wrong project'];

    private Company $company;

    private array $projects;

    private array $engineers;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Site Co', 'code' => 'SITE-TEST']);
        foreach (['Zope', 'Hotel'] as $name) {
            $this->projects[] = Project::create(['company_id' => $this->company->id, 'reference' => "PRJ-{$name}", 'name' => $name, 'contract_amount' => 1000, 'currency_code' => 'USD'])->id;
        }
        foreach (['Cali', 'Axmed'] as $index => $name) {
            $this->engineers[] = $id = DB::table('engineers')->insertGetId(['company_id' => $this->company->id, 'name' => $name, 'phone' => "06150000{$index}"]);
            foreach ($this->projects as $project) {
                DB::table('project_engineers')->insert(['project_id' => $project, 'engineer_id' => $id, 'sends_reports' => true]);
            }
        }
    }

    public function test_an_engineer_reports_the_day_with_their_workers_and_it_costs_nothing(): void
    {
        $this->signIn(['view site reports', 'create site reports', 'delete site reports']);
        [$zope, $hotel] = $this->projects;
        $ali = $this->worker('Ali');
        $nur = $this->worker('Nur');
        $report = fn (int $project, array $marks, string $done = 'Columns') => $this->postJson(self::API . 'site-reports', ['project_id' => $project, 'engineer_id' => $this->engineers[0], 'work_done' => $done,
            'workers' => array_map(fn ($id, $status) => compact('id', 'status'), array_keys($marks), $marks)]);

        $report($zope, [], '')->assertUnprocessable()->assertJsonValidationErrors(['work_done']);
        $id = $report($zope, [$ali => 'present', $nur => 'absent'])->assertOk()->assertJsonPath('data.date', WorkWeek::today())->json('data.id');
        // The same day corrects the same report.
        $this->assertSame($id, $report($zope, [$nur => 'present'], 'Columns and beams')->assertOk()->json('data.id'));
        $this->getJson(self::API . 'site-reports')->assertOk()->assertJsonCount(1, 'data.reports')->assertJsonPath('data.reports.0.present', 2)->assertJsonPath('data.reports.0.work_done', 'Columns and beams');

        // Nobody is at two projects on one day, and a worker of another engineer is refused.
        $report($hotel, [$ali => 'present'])->assertStatus(422);
        $report($hotel, [$this->worker('Other', 1) => 'present'])->assertStatus(422);
        $this->assertSame(1, DB::table('site_reports')->count());

        foreach (['attendance', 'attendance_details', 'construction_expenses', 'project_items', 'employees'] as $table) {
            $this->assertSame(0, DB::table($table)->count(), $table);
        }

        // A worker who left keeps the days they worked.
        $this->patchJson(self::API . "site-workers/{$ali}", ['is_active' => false])->assertOk();
        $this->getJson(self::API . "site-reports/{$id}")->assertOk()->assertJsonCount(2, 'data.workers');

        $this->deleteJson(self::API . "site-reports/{$id}", self::REASON)->assertNoContent();
        $this->assertSame(0, DB::table('site_report_workers')->count());
        $this->assertDatabaseHas('deleted_records', ['module' => 'site_reports', 'record_id' => $id]);
    }

    public function test_photos_are_added_and_deleted_on_the_day_itself_only(): void
    {
        $this->signIn(['view site reports', 'create site reports']);
        $id = $this->postJson(self::API . 'site-reports', ['project_id' => $this->projects[0], 'engineer_id' => $this->engineers[0], 'work_done' => 'Roof', 'workers' => []])->assertOk()->json('data.id');
        $url = self::API . "site-reports/{$id}/images";
        try {
            $this->postJson($url, ['image' => UploadedFile::fake()->create('plan.pdf', 10, 'application/pdf')])->assertUnprocessable();
            $image = $this->postJson($url, ['image' => $this->photo()])->assertCreated()->json('data');
            $this->assertFileExists(public_path($image['image_url']));
            $this->deleteJson("{$url}/{$image['id']}")->assertUnprocessable();
            $this->postJson($url, ['image' => $this->photo()])->assertCreated();
            $this->deleteJson("{$url}/{$image['id']}", self::REASON)->assertNoContent();

            $this->travel(1)->days();
            $this->postJson($url, ['image' => $this->photo()])->assertStatus(409);
            $this->getJson(self::API . "site-reports/{$id}")->assertOk()->assertJsonCount(1, 'data.images');
            $this->deleteJson(self::API . "site-reports/{$id}", self::REASON)->assertForbidden();
        } finally {
            File::deleteDirectory(public_path("upload/construction/site-reports/{$id}"));
        }
    }

    public function test_an_account_of_an_engineer_sees_and_sends_only_their_own_reports(): void
    {
        $office = $this->signIn(['view site reports', 'create site reports', 'view projects', 'edit projects', 'view users']);
        $body = fn (int $engineer) => ['project_id' => $this->projects[0], 'engineer_id' => $engineer, 'work_done' => 'Walls', 'workers' => []];
        [$cali, $axmed] = $this->engineers;
        $others = $this->postJson(self::API . 'site-reports', $body($axmed))->assertOk()->json('data.id');
        $othersWorker = $this->worker('Nur', 1);
        $account = User::factory()->create(['status' => 'active']);
        $account->forceFill(['company_id' => $this->company->id])->save();
        $account->givePermissionTo(['view site reports', 'create site reports']);
        $row = fn (int $engineer) => self::API . 'project-engineers/' . DB::table('project_engineers')->where('engineer_id', $engineer)->value('id');
        $this->patchJson($row($cali), ['user_id' => $account->id])->assertOk();
        // One account is one engineer.
        $this->patchJson($row($axmed), ['user_id' => $account->id])->assertUnprocessable()->assertJsonValidationErrors(['user_id']);

        Sanctum::actingAs($account);
        $this->getJson(self::API . 'site-reports')->assertOk()->assertJsonCount(0, 'data.reports');
        $this->getJson(self::API . "site-reports/{$others}")->assertNotFound();
        $this->postJson(self::API . 'site-reports', $body($axmed))->assertNotFound();
        $this->patchJson(self::API . "site-workers/{$othersWorker}", ['name' => 'Changed'])->assertNotFound();
        $this->assertSame([$cali, $cali], array_column($this->getJson(self::API . 'site-reports/options')->assertOk()->json('data'), 'engineer_id'));
        $this->postJson(self::API . 'site-reports', $body($cali))->assertOk();
        $this->getJson(self::API . 'projects')->assertForbidden();

        // A project that does not use it refuses the report, and an engineer with an account is never forgotten.
        DB::table('project_engineers')->where('project_id', $this->projects[0])->where('engineer_id', $cali)->update(['sends_reports' => false]);
        $this->postJson(self::API . 'site-reports', $body($cali))->assertNotFound();
        DB::table('site_reports')->where('engineer_id', $cali)->delete();
        Sanctum::actingAs($office);
        foreach (DB::table('project_engineers')->where('engineer_id', $cali)->pluck('id') as $id) {
            $this->deleteJson(self::API . "project-engineers/{$id}", self::REASON)->assertNoContent();
        }
        $this->assertDatabaseHas('engineers', ['id' => $cali, 'user_id' => $account->id]);
    }

    public function test_it_takes_the_permissions_and_stays_inside_the_company(): void
    {
        $this->signIn([]);
        $this->getJson(self::API . 'site-reports')->assertForbidden();
        $this->signIn(['view site reports']);
        $this->getJson(self::API . 'site-reports/options')->assertForbidden();

        $this->signIn(['view site reports', 'create site reports'], Company::create(['name' => 'Elsewhere', 'code' => 'ELSE']));
        $this->getJson(self::API . 'site-reports/options')->assertOk()->assertJsonCount(0, 'data');
        $this->postJson(self::API . 'site-reports', ['project_id' => $this->projects[0], 'engineer_id' => $this->engineers[0], 'work_done' => 'X', 'workers' => []])->assertNotFound();
    }

    private function worker(string $name, int $engineer = 0): int
    {
        $department = DB::table('work_categories')->value('id') ?? DB::table('work_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'WC-1', 'name' => 'Masonry']);

        return $this->postJson(self::API . 'site-workers', ['engineer_id' => $this->engineers[$engineer], 'name' => $name, 'phone' => '07' . crc32($name), 'work_category_id' => $department])->assertCreated()->json('data.id');
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent('roof.gif', base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'));
    }

    private function signIn(array $permissions, ?Company $company = null): User
    {
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => ($company ?? $this->company)->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);

        return $user;
    }
}
