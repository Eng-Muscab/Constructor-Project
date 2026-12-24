<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class RecordImagesTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    private string $publicFolder;

    /** Test pictures go to a temporary folder, never to the real uploads. */
    protected function setUp(): void
    {
        parent::setUp();
        $this->publicFolder = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'construction-tests-' . bin2hex(random_bytes(6));
        File::makeDirectory($this->publicFolder);
        $this->app->usePublicPath($this->publicFolder);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->publicFolder);
        parent::tearDown();
    }

    public function test_an_uploaded_user_photo_opens_from_the_public_folder_and_is_saved(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $company = Company::create(['name' => 'Photo Co', 'code' => 'PHOTO-TEST']);
        $this->signIn($company, ['view users', 'edit users']);
        $user = User::factory()->create(['company_id' => $company->id]);

        $url = $this->postJson('/api/v1/users/upload-photo', ['photo' => UploadedFile::fake()->createWithContent('me.png', base64_decode(self::PNG))])->assertOk()->json('data.url');
        $this->assertStringStartsWith('/upload/profile_images/', $url);
        $this->assertFileExists(public_path($url));
        $this->patchJson("/api/v1/users/{$user->id}", ['profile_image' => $url])->assertOk();
        $this->assertSame($url, $user->fresh()->profile_image);
    }

    public function test_a_project_can_have_many_images(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $company = Company::create(['name' => 'Images Co', 'code' => 'IMG-TEST']);
        $project = Project::create(['company_id' => $company->id, 'reference' => 'PRJ-IMG', 'name' => 'Bridge']);
        $url = "/api/v1/construction/projects/{$project->id}/images";
        $file = fn (string $name) => UploadedFile::fake()->createWithContent($name, base64_decode(self::PNG));
        $this->signIn($company, ['view projects', 'edit projects']);

        $paths = [];
        try {
            foreach (['front.png', 'roof.png'] as $name) {
                $paths[] = public_path($this->postJson($url, ['image' => $file($name)])->assertCreated()->json('data.image_url'));
                $this->assertFileExists(end($paths));
            }
            // A real file, because fakes report their type from the name instead of the content.
            $script = tempnam(sys_get_temp_dir(), 'img');
            file_put_contents($script, '<?php echo 1;');
            $this->postJson($url, ['image' => new UploadedFile($script, 'page.png', 'image/png', null, true)])->assertStatus(422);
            unlink($script);
            $images = $this->getJson($url)->assertOk()->assertJsonCount(2, 'data')
                ->assertJsonPath('data.0.title', 'front')->assertJsonPath('data.0.is_primary', true)
                ->assertJsonPath('data.1.title', 'roof')->assertJsonPath('data.1.is_primary', false)->assertJsonPath('data.1.who', 'Amina')->json('data');
            $cover = fn () => DB::table('projects')->where('id', $project->id)->value('image_url');
            $this->assertSame($images[0]['image_url'], $cover());

            $this->signIn(Company::create(['name' => 'Other', 'code' => 'IMG-OTHER']), ['view projects', 'edit projects']);
            $this->getJson($url)->assertNotFound();
            $this->deleteJson("{$url}/{$images[0]['id']}", ['reason' => 'Entered twice by mistake'])->assertNotFound();
            $this->patchJson("{$url}/{$images[1]['id']}/primary")->assertNotFound();
            $this->signIn($company, ['view projects']);
            $this->postJson($url, ['image' => $file('no.png')])->assertForbidden();
            $this->patchJson("{$url}/{$images[1]['id']}/primary")->assertForbidden();

            $this->signIn($company, ['view projects', 'edit projects']);
            // Another image can be chosen, a new one can be added as the primary, and deleting it hands over to the newest left.
            $this->patchJson("{$url}/{$images[1]['id']}/primary")->assertOk()->assertJsonPath('data.0.title', 'roof')->assertJsonPath('data.0.is_primary', true);
            $this->assertSame($images[1]['image_url'], $cover());
            $added = $this->postJson($url, ['image' => $file('gate.png'), 'is_primary' => '1'])->assertCreated()->assertJsonPath('data.is_primary', true)->json('data');
            $this->assertSame($added['image_url'], $cover());
            $this->deleteJson("{$url}/{$added['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
            $this->assertSame($images[1]['image_url'], $cover());
            $this->deleteJson("{$url}/{$images[1]['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
            $this->assertSame($images[0]['image_url'], $cover());
            $this->assertFileDoesNotExist($paths[1]);
            $this->getJson("/api/v1/construction/projects/{$project->id}/details")->assertOk()
                ->assertJsonCount(1, 'data.images')->assertJsonPath('data.images.0.title', 'front');
        } finally {
            File::deleteDirectory(public_path("upload/construction/project-images/{$project->id}"));
        }
    }

    public function test_other_details_pages_keep_their_own_images(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $company = Company::create(['name' => 'Images Co', 'code' => 'IMG-TEST']);
        $modules = ['employees', 'customers', 'suppliers', 'materials'];
        $rows = [
            'employees' => ['employee_no' => 'E1', 'first_name' => 'Ali', 'last_name' => 'Nur', 'hire_date' => '2026-01-01'],
            'customers' => ['customer_code' => 'C1', 'name' => 'City'],
            'suppliers' => ['supplier_code' => 'S1', 'name' => 'Steel Co'],
            'materials' => ['code' => 'M1', 'name' => 'Cement', 'unit' => 'bag'],
        ];
        $file = fn () => UploadedFile::fake()->createWithContent('photo.png', base64_decode(self::PNG));
        $this->signIn($company, [...array_map(fn ($m) => "view {$m}", $modules), ...array_map(fn ($m) => "edit {$m}", $modules)]);

        $urls = $folders = [];
        try {
            foreach ($modules as $module) {
                $id = DB::table($module)->insertGetId($rows[$module] + ['company_id' => $company->id, 'created_at' => now(), 'updated_at' => now()]);
                $folders[] = public_path("upload/construction/{$module}-images/{$id}");
                $urls[$module] = "/api/v1/construction/{$module}/{$id}/images";
                $image = $this->postJson($urls[$module], ['image' => $file()])->assertCreated()->json('data');
                $this->getJson($urls[$module])->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.can_delete', true);
                $images[$module] = $image;
            }
            // An image is only reachable through its own record.
            $this->deleteJson("{$urls['customers']}/{$images['employees']['id']}", ['reason' => 'Entered twice by mistake'])->assertNotFound();
            $this->deleteJson("{$urls['employees']}/{$images['employees']['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
            $this->assertFileDoesNotExist(public_path($images['employees']['image_url']));
            $this->getJson($urls['employees'])->assertJsonCount(0, 'data');
            $this->getJson($urls['customers'])->assertJsonCount(1, 'data');

            $this->signIn(Company::create(['name' => 'Other', 'code' => 'IMG-OTHER']), ['view customers', 'edit customers']);
            $this->getJson($urls['customers'])->assertNotFound();
            $this->postJson($urls['customers'], ['image' => $file()])->assertNotFound();
            $this->signIn($company, ['view customers']);
            $this->postJson($urls['customers'], ['image' => $file()])->assertForbidden();
            $this->getJson('/api/v1/construction/departments/1/images')->assertNotFound();
        } finally {
            array_map(fn ($folder) => File::deleteDirectory($folder), $folders);
        }
    }

    private function signIn(Company $company, array $permissions): void
    {
        $user = User::factory()->create(['status' => 'active', 'name' => 'Amina']);
        $user->forceFill(['company_id' => $company->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);
    }
}
