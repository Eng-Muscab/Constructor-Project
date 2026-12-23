<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class ProjectBreakdownTest extends TestCase
{
    use RefreshDatabase;

    private Company $company;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Breakdown Co', 'code' => 'BRK-TEST']);
        $this->project = $this->makeProject($this->company, 'Zope', 100000);
        $this->signIn(['view projects', 'edit projects', 'create construction expenses', 'edit construction expenses', 'approve construction expenses']);
    }

    public function test_each_project_gets_three_sections_with_a_40_60_budget_split(): void
    {
        $this->getJson($this->url('breakdown'))->assertOk()
            ->assertJsonCount(3, 'data.sections')
            ->assertJsonPath('data.sections.0.code', 'structural')
            ->assertJsonPath('data.sections.0.allocated_amount', 40000)
            ->assertJsonPath('data.sections.1.code', 'other')
            ->assertJsonPath('data.sections.1.allocated_amount', 0)
            ->assertJsonPath('data.sections.2.code', 'finishing')
            ->assertJsonPath('data.sections.2.allocated_amount', 60000);

        $this->getJson($this->url('breakdown'))->assertOk()->assertJsonCount(3, 'data.sections');
        $this->assertSame(3, DB::table('project_sections')->count());
    }

    public function test_split_must_total_100_and_amounts_add_up_to_the_contract(): void
    {
        $this->project->update(['contract_amount' => 100.01]);
        $ids = array_column($this->sections(), 'id');
        $split = fn (array $percents) => ['sections' => array_map(
            fn ($id, $percent) => ['id' => $id, 'budget_percent' => $percent], $ids, $percents
        )];

        $this->putJson($this->url('sections'), $split([40, 10, 60]))->assertStatus(422);
        $this->putJson($this->url('sections'), ['sections' => [['id' => $ids[0], 'budget_percent' => 100]]])->assertStatus(422);

        $sections = $this->putJson($this->url('sections'), $split([33.33, 33.33, 33.34]))->assertOk()->json('data.sections');
        $this->assertSame(100.01, round(array_sum(array_column($sections, 'allocated_amount')), 2));
    }

    public function test_items_nest_and_parents_total_their_children(): void
    {
        [$structural, , $finishing] = $this->sections();
        $add = fn (array $item) => $this->postJson($this->url('items'), $item + ['project_section_id' => $structural['id'], 'type' => 'work']);

        $group = $add(['name' => 'Materials', 'planned_amount' => 999])->assertCreated()->json('data');
        $child = $add(['name' => 'Steel', 'type' => 'material', 'parent_id' => $group['id'], 'planned_amount' => 1500.5])->assertCreated()->json('data');
        $add(['name' => 'Cement', 'type' => 'material', 'parent_id' => $group['id'], 'planned_amount' => 500])->assertCreated();
        $add(['name' => 'Wrong section', 'project_section_id' => $finishing['id'], 'parent_id' => $group['id']])->assertStatus(422);

        $section = $this->sections()[0];
        $this->assertSame(2000.5, $section['planned_amount']);
        $this->assertCount(2, $section['items'][0]['children']);

        $this->patchJson("/api/v1/construction/project-items/{$child['id']}", ['planned_amount' => 100])->assertOk();
        $this->deleteJson("/api/v1/construction/project-items/{$group['id']}")->assertStatus(409);
        $this->deleteJson("/api/v1/construction/project-items/{$child['id']}")->assertNoContent();
        $this->assertEquals(500, $this->sections()[0]['planned_amount']);
    }

    public function test_only_approved_expenses_count_as_spent_and_sections_must_match_the_project(): void
    {
        $structuralId = $this->sections()[0]['id'];
        $categoryId = DB::table('expense_categories')->insertGetId([
            'company_id' => $this->company->id, 'name' => 'Site', 'code' => 'SITE', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $expense = fn (string $no, array $extra = []) => $this->postJson('/api/v1/construction/construction-expenses', $extra + [
            'project_id' => $this->project->id, 'project_section_id' => $structuralId, 'expense_category_id' => $categoryId,
            'expense_no' => $no, 'description' => 'Test', 'amount' => 250, 'currency_code' => 'USD', 'expense_date' => '2026-12-01',
        ]);

        $approvedId = $expense('E-1')->assertCreated()->json('data.id');
        $expense('E-2')->assertCreated();
        $expense('E-3', ['currency_code' => 'EUR'])->assertCreated();
        $expense('E-4', ['project_section_id' => null])->assertCreated();
        $rejectedId = $expense('E-7')->assertCreated()->json('data.id');
        $this->postJson("/api/v1/construction/construction-expenses/{$approvedId}/decision", ['decision' => 'approved'])->assertOk();
        $this->postJson("/api/v1/construction/construction-expenses/{$rejectedId}/decision", ['decision' => 'rejected'])->assertOk();
        $this->postJson("/api/v1/construction/construction-expenses/{$rejectedId}/decision", ['decision' => 'approved'])->assertStatus(409);

        $this->getJson($this->url('breakdown'))->assertOk()
            ->assertJsonPath('data.sections.0.spent_amount', 250)
            ->assertJsonPath('data.sections.0.pending_amount', 250)
            ->assertJsonPath('data.unassigned_expenses.pending_amount', 250)
            ->assertJsonPath('data.other_currency_expense_count', 1);

        $expense('E-6', ['currency_code' => null])->assertCreated()->assertJsonPath('data.currency_code', 'USD');

        $second = $this->makeProject($this->company, 'Second', 10);
        $expense('E-5', ['project_id' => $second->id])->assertStatus(422);
        $pendingId = DB::table('construction_expenses')->where('expense_no', 'EXP-0002')->value('id');
        $this->patchJson("/api/v1/construction/construction-expenses/{$pendingId}", ['project_id' => $second->id, 'expense_category_id' => $categoryId])
            ->assertOk()->assertJsonPath('data.project_section_id', null);
    }

    public function test_approved_expenses_are_locked_and_deleted_ones_are_not_counted(): void
    {
        [$structural, , $finishing] = $this->sections();
        $categoryId = DB::table('expense_categories')->insertGetId([
            'company_id' => $this->company->id, 'name' => 'Site', 'code' => 'SITE', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $id = DB::table('construction_expenses')->insertGetId([
            'company_id' => $this->company->id, 'project_id' => $this->project->id, 'expense_category_id' => $categoryId,
            'expense_no' => 'L-1', 'description' => 'Test', 'amount' => 1200, 'currency_code' => 'USD', 'expense_date' => '2026-12-01',
        ]);
        $patch = fn (array $data) => $this->patchJson("/api/v1/construction/construction-expenses/{$id}", $data + ['expense_category_id' => $categoryId]);
        $other = $this->makeProject($this->company, 'Second', 10);

        $patch(['amount' => 1300])->assertOk();

        foreach (['approved', 'partially_paid', 'paid'] as $status) {
            DB::table('construction_expenses')->where('id', $id)->update(['status' => $status, 'project_section_id' => null]);
            $patch(['amount' => 5000])->assertStatus(409);
            $patch(['currency_code' => 'EUR'])->assertStatus(409);
            $patch(['project_id' => $other->id])->assertStatus(409);
            $patch(['project_id' => null])->assertStatus(409);
            $patch(['project_section_id' => $structural['id']])->assertOk();
            $patch(['project_section_id' => $finishing['id']])->assertStatus(409);
            $patch(['project_section_id' => null])->assertStatus(409);
            $patch(['description' => "Now {$status}", 'amount' => 1300, 'currency_code' => null, 'project_id' => $this->project->id, 'project_section_id' => $structural['id']])
                ->assertOk()->assertJsonPath('data.description', "Now {$status}");
        }

        $this->assertEquals(1300, $this->sections()[0]['spent_amount']);
        DB::table('construction_expenses')->where('id', $id)->update(['deleted_at' => now()]);
        $this->assertEquals(0, $this->sections()[0]['spent_amount']);
    }

    public function test_breakdown_is_company_scoped_and_needs_edit_permission_to_change(): void
    {
        $item = $this->postJson($this->url('items'), ['project_section_id' => $this->sections()[0]['id'], 'type' => 'work', 'name' => 'Foundation'])->json('data');

        $this->signIn(['view projects']);
        $this->getJson($this->url('breakdown'))->assertOk();
        $this->deleteJson("/api/v1/construction/project-items/{$item['id']}")->assertForbidden();

        $this->signIn(['view projects', 'edit projects'], Company::create(['name' => 'Other', 'code' => 'OTHER-BRK']));
        $this->getJson($this->url('breakdown'))->assertNotFound();
        $this->patchJson("/api/v1/construction/project-items/{$item['id']}", ['name' => 'Hacked'])->assertNotFound();
    }

    private function url(string $path): string
    {
        return "/api/v1/construction/projects/{$this->project->id}/{$path}";
    }

    private function sections(): array
    {
        return $this->getJson($this->url('breakdown'))->assertOk()->json('data.sections');
    }

    private function makeProject(Company $company, string $name, float $amount): Project
    {
        return Project::create(['company_id' => $company->id, 'reference' => "PRJ-{$name}", 'name' => $name, 'contract_amount' => $amount, 'currency_code' => 'USD']);
    }

    private function signIn(array $permissions, ?Company $company = null): void
    {
        $user = User::factory()->create(['status' => 'active', 'user_type' => 'admin']);
        $user->forceFill(['company_id' => ($company ?? $this->company)->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);
    }
}
