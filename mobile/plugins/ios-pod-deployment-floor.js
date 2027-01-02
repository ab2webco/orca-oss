const { withPodfile } = require('expo/config-plugins')

const POD_FLOOR_MARKER = '# Pods below the app floor are raised to it (ORCA-1841).'

// Inserted after react_native_post_install so nothing later lowers a target again.
const POD_FLOOR_BLOCK = `    ${POD_FLOOR_MARKER}
    pod_floor = Gem::Version.new(podfile_properties['ios.deploymentTarget'] || '15.1')
    installer.pods_project.targets.each do |pod_target|
      pod_target.build_configurations.each do |build_configuration|
        current = build_configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current && Gem::Version.new(current) < pod_floor
          build_configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = pod_floor.to_s
        end
      end
    end
`

const POST_INSTALL_CALL = 'react_native_post_install('

function raisePodsBelowAppFloor(podfile) {
  if (podfile.includes(POD_FLOOR_MARKER)) {
    return podfile
  }
  const callStart = podfile.indexOf(POST_INSTALL_CALL)
  const callEnd = callStart === -1 ? -1 : podfile.indexOf('\n    )\n', callStart)
  if (callStart === -1 || podfile.includes(POST_INSTALL_CALL, callStart + 1) || callEnd === -1) {
    throw new Error(
      "Podfile has no single react_native_post_install( call closed by '    )'; " +
        'the pod deployment floor plugin cannot place its block (ORCA-1841)'
    )
  }
  const insertAt = callEnd + '\n    )\n'.length
  return podfile.slice(0, insertAt) + POD_FLOOR_BLOCK + podfile.slice(insertAt)
}

// Why: Xcode 27 refuses pod targets below iOS 15.0, and some pods' resource bundles still declare 9.0 to 13.4.
function withIosPodDeploymentFloor(config) {
  return withPodfile(config, (cfg) => {
    cfg.modResults.contents = raisePodsBelowAppFloor(cfg.modResults.contents)
    return cfg
  })
}

module.exports = withIosPodDeploymentFloor
module.exports.raisePodsBelowAppFloor = raisePodsBelowAppFloor
module.exports.POD_FLOOR_MARKER = POD_FLOOR_MARKER
