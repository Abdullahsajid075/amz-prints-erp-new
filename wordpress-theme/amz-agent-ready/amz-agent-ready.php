<?php
/**
 * Plugin Name: AMZ Agent Ready
 * Description: Helps search engines and AI agents read amzprints.com: business details, canonical link, sitemap dates, robots.txt terms, a Markdown homepage and agent tools.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * Author: AMZ Prints
 *
 * Works beside any theme. The agent tools run on the ERP API
 * (api/_lib/lib/agentPages.js); this plugin only points to them.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'AMZ_AGENT_MCP_URL', 'https://api.amzprints.com/mcp' );

/**
 * Jetpack prints the business details for search engines. Fill in the ones
 * nobody has typed in Jetpack > SEO; a value typed there always wins.
 * Same details as the Contact page. Change both together.
 */
function amz_agent_business_details( $saved ) {
	$saved = is_array( $saved ) ? $saved : array();
	$open  = array(
		'opens'  => '09:00',
		'closes' => '20:00',
	);

	$organization = array_filter( (array) ( $saved['organization'] ?? array() ) );
	$local        = array_filter( (array) ( $saved['localBusiness'] ?? array() ) );
	$address      = array_filter( (array) ( $local['address'] ?? array() ) );
	$hours        = array_filter(
		(array) ( $local['openingHours'] ?? array() ),
		static function ( $day ) {
			return ! empty( $day['opens'] );
		}
	);

	$saved['organization'] = $organization + array(
		'email'  => 'info@amzprints.com',
		'sameAs' => array(
			'https://www.facebook.com/amazonprintings/',
			'https://www.instagram.com/amazonprintings/',
			'https://www.tiktok.com/@amazonprintings',
		),
	);

	$local['address']       = $address ? $address : array(
		'streetAddress'   => 'King Road',
		'addressLocality' => 'Mandi Bahauddin',
		'addressRegion'   => 'Punjab',
		'addressCountry'  => 'PK',
	);
	$local['openingHours']  = $hours ? $hours : array_fill_keys( array( 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa' ), $open );
	$saved['localBusiness'] = $local + array(
		'enabled'   => true,
		'telephone' => '+923276650001',
	);

	return $saved;
}
add_filter( 'option_jetpack_seo_schema_settings_v1', 'amz_agent_business_details' );
add_filter( 'default_option_jetpack_seo_schema_settings_v1', 'amz_agent_business_details' );

/** WordPress adds a canonical link to every single page, but not to this kind of front page. */
function amz_agent_canonical() {
	if ( is_front_page() && ! is_singular() && ! is_paged() && ! function_exists( 'jetpack_canonical_urls_output_tag' ) ) {
		echo '<link rel="canonical" href="' . esc_url( home_url( '/' ) ) . '" />' . "\n";
	}
}
add_action( 'wp_head', 'amz_agent_canonical' );

/** Say when each part of the sitemap last changed. */
function amz_agent_sitemap_date( $entry, $object_type, $object_subtype ) {
	if ( 'post' === $object_type && $object_subtype && empty( $entry['lastmod'] ) ) {
		$changed = get_lastpostmodified( 'GMT', $object_subtype );
		if ( $changed ) {
			$entry['lastmod'] = gmdate( DATE_W3C, strtotime( $changed . ' UTC' ) );
		}
	}
	return $entry;
}
add_filter( 'wp_sitemaps_index_entry', 'amz_agent_sitemap_date', 10, 3 );

/** Search may use the content; training AI models on it is not allowed. */
function amz_agent_robots( $output ) {
	if ( false !== stripos( $output, 'content-signal:' ) ) {
		return $output;
	}
	return preg_replace( '/^User-agent:[ \t]*\*[ \t]*$/mi', "$0\nContent-Signal: search=yes, ai-train=no", $output, 1 );
}
add_filter( 'robots_txt', 'amz_agent_robots', 100 );

/** Whether this visitor asks for Markdown and not for a web page. */
function amz_agent_wants_markdown( $accept ) {
	return false !== stripos( $accept, 'text/markdown' ) && false === stripos( $accept, 'text/html' );
}

/** The homepage as Markdown is llms.txt: the same summary and links. */
function amz_agent_markdown_home() {
	if ( ! is_front_page() || is_paged() || is_search() ) {
		return;
	}
	header( 'Vary: Accept', false );
	header( 'Link: </llms.txt>; rel="describedby"; type="text/plain"', false );

	$file = ABSPATH . 'llms.txt';
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- only compared, never printed.
	if ( ! amz_agent_wants_markdown( (string) ( $_SERVER['HTTP_ACCEPT'] ?? '' ) ) || ! is_readable( $file ) ) {
		return;
	}
	nocache_headers();
	header( 'Content-Type: text/markdown; charset=utf-8' );
	readfile( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	exit;
}
add_action( 'template_redirect', 'amz_agent_markdown_home', -1 );

/** What agents can do here, and where. */
function amz_agent_server_card() {
	return array(
		'name'             => 'amazon-printings',
		'title'            => 'Amazon Printings',
		'version'          => '1.0.0',
		'description'      => 'Read-only tools: search the product catalogue and track an order.',
		'documentationUrl' => home_url( '/llms.txt' ),
		'transport'        => array(
			'type'     => 'streamable-http',
			'endpoint' => AMZ_AGENT_MCP_URL,
		),
		'capabilities'     => array( 'tools' => new stdClass() ),
		'authentication'   => array( 'required' => false ),
	);
}

function amz_agent_serve_card() {
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- only compared, never printed.
	$path = strtok( (string) ( $_SERVER['REQUEST_URI'] ?? '' ), '?' );
	if ( '/.well-known/mcp/server-card.json' !== $path ) {
		return;
	}
	header( 'Access-Control-Allow-Origin: *' );
	header( 'Cache-Control: public, max-age=300' );
	header( 'Content-Type: application/json; charset=utf-8' );
	echo wp_json_encode( amz_agent_server_card(), JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.Security.EscapeOutput
	exit;
}
add_action( 'init', 'amz_agent_serve_card', 0 );

/** Offer the tools to an AI agent in the browser. Browsers without that feature do nothing. */
function amz_agent_browser_tools() {
	?>
<script>
(function () {
	var context = document.modelContext || navigator.modelContext;
	if (!context || typeof context.registerTool !== 'function') return;
	function ask(method, params) {
		return fetch(<?php echo wp_json_encode( AMZ_AGENT_MCP_URL ); ?>, {
			method: 'POST',
			credentials: 'omit',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method, params: params })
		}).then(function (response) { return response.json(); }).then(function (answer) {
			if (answer.error) throw new Error(answer.error.message);
			return answer.result;
		});
	}
	ask('tools/list', {}).then(function (list) {
		list.tools.forEach(function (tool) {
			context.registerTool(Object.assign({}, tool, {
				execute: function (input) { return ask('tools/call', { name: tool.name, arguments: input || {} }); }
			}));
		});
	}).catch(function (error) { console.warn('Agent tools not available', error); });
})();
</script>
	<?php
}
add_action( 'wp_footer', 'amz_agent_browser_tools', 99 );
