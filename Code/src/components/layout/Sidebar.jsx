/* eslint-disable react/prop-types */
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  Box,
  VStack,
  Flex,
  Text,
  Icon,
  Image,
  Divider,
  useColorModeValue,
  Drawer,
  DrawerContent,
  DrawerOverlay,
  DrawerCloseButton,
  IconButton,
  useDisclosure,
  Tooltip,
  useBreakpointValue,
} from '@chakra-ui/react'
import {
  HomeIcon,
  UserGroupIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ArrowLeftOnRectangleIcon,
  CalendarIcon,
  Bars3Icon,
  BuildingOfficeIcon,
  UserIcon,
  AcademicCapIcon,
  MapPinIcon,
  UsersIcon,
  IdentificationIcon,
  QueueListIcon,
  ClipboardDocumentIcon,
  MoonIcon,
  DocumentCheckIcon,
  PencilSquareIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline'
import { authService } from '../../services/authService'
import { useState, useRef } from 'react'
import { Portal } from '@chakra-ui/react'
import Logo from '../../assets/img/FLAME.png'

// White pill selector that extends outward
const WhitePillSelector = ({ isActive, isCollapsed }) => {
  if (!isActive || isCollapsed) return null;

  return (
    <Box
      position="absolute"
      top="0"
      left="-8px"
      right="-32px"
      bottom="0"
      zIndex="0"
      bg="white"
      borderRadius="32px 100px 100px 32px"
      boxShadow="0px 8px 24px rgba(0,0,0,0.08)"
      transition="all 0.24s ease-out"
      _before={{
        content: '""',
        position: 'absolute',
        top: '50%',
        right: '-16px',
        transform: 'translateY(-50%)',
        width: '32px',
        height: '32px',
        borderRadius: '50%',
        bg: 'white',
        boxShadow: '0px 4px 12px rgba(0,0,0,0.1)',
      }}
      _after={{
        content: '""',
        position: 'absolute',
        top: '50%',
        right: '-16px',
        transform: 'translateY(-50%)',
        width: '28px',
        height: '28px',
        borderRadius: '50%',
        bg: 'white',
      }}
    />
  );
};

// Floating NavItem Content with white pill for active state
const NavItemContent = ({ item, isActive, isCollapsed, iconSize, fontSize, isSecondary }) => {
  const sidebarBg = useColorModeValue('blue.700', 'purple.800');
  const activeTextColor = useColorModeValue('blue.700', 'purple.800');
  const activeIconColor = useColorModeValue('blue.700', 'purple.800');
  const inactiveTextColor = 'white';
  const inactiveIconColor = 'whiteAlpha.900';
  
  return (
    <Flex
      align="center"
      justify={isCollapsed ? 'center' : 'flex-start'}
      px={isCollapsed ? 2 : 4}
      py={3}
      rounded="xl"
      transition="all 0.24s ease-out"
      transform={isActive ? 'scale(1.02)' : 'scale(1)'}
      _hover={{
        transform: isCollapsed ? 'scale(1.05)' : 'scale(1.04)',
        bg: isActive ? 'white' : 'whiteAlpha.200',
      }}
      opacity={isSecondary ? 0.9 : 1}
      whiteSpace="nowrap"
      overflow="hidden"
      position="relative"
      zIndex="1"
      cursor="pointer"
      bg={isActive ? 'white' : 'transparent'}
    >
      <Icon 
        as={item.icon} 
        boxSize={iconSize} 
        color={isActive ? activeIconColor : inactiveIconColor} 
        transition="all 0.24s ease-out"
        strokeWidth={isActive ? 2 : 1.5}
      />
      {!isCollapsed && (
        <Text 
          ml={3} 
          fontSize={fontSize} 
          fontWeight={isActive ? "bold" : "medium"} 
          color={isActive ? activeTextColor : inactiveTextColor}
          transition="all 0.24s ease-out"
          textOverflow="ellipsis" 
          overflow="hidden"
          letterSpacing={isActive ? '0.02em' : 'normal'}
        >
          {item.name}
        </Text>
      )}
    </Flex>
  );
};

function Sidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = authService.getCurrentUser()
  const { isOpen, onOpen, onClose } = useDisclosure()
  const isDesktop = useBreakpointValue({ base: false, md: true })
  const [isCollapsed, setIsCollapsed] = useState(isDesktop)
  const timeoutRef = useRef(null)
  
  const containerRef = useRef(null)
  
  // Responsive values
  const sidebarWidth = useBreakpointValue({ base: '64px', md: '220px', lg: '240px' })
  const collapsedWidth = useBreakpointValue({ base: '64px', md: '64px', lg: '72px' })
  const iconSize = useBreakpointValue({ base: '20px', md: '20px', lg: '24px' })
  const fontSize = useBreakpointValue({ base: '12px', md: '14px' })
  const spacing = useBreakpointValue({ base: 1, md: 2, lg: 3 })
  const logoSize = useBreakpointValue({ base: '36px', md: '64px', lg: '72px' })
  const paddingX = useBreakpointValue({ base: 2, md: 3, lg: 4 })
  const margin = useBreakpointValue({ base: 3, md: 4, lg: 6 })
  
  // Solid sidebar background (no transparency)
  const sidebarBg = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
    'linear-gradient(135deg, #4c1d95 0%, #7e22ce 100%)'
  )
  
  const borderColor = useColorModeValue('blue.800', 'purple.900')
  
  const allNavigation = [
    { name: 'Dashboard', href: '/', icon: HomeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentInfo', href: '/roles', icon: AcademicCapIcon, roles: ['admin', 'RC', 'Council', 'user', 'AdminLite'] },
    { name: 'Student Housing', href: '/departments', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Parent Info', href: '/parentsinfo', icon: UsersIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Tracking Info', href: '/trackinginfo', icon: MapPinIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentStatus', href: '/studentStatus', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'AdminLite'] },
    { name: 'NightOut Status', href: '/nightout', icon: MoonIcon, roles: ['admin', 'RC', 'user', 'AdminLite'] },
    { name: 'Declaration Form', href: '/declaration-form', icon: PencilSquareIcon, roles: ['admin', 'Council'] },
    { name: 'IDcard generation', href: '/analytics', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Dean Certificates', href: '/certificates', icon: DocumentCheckIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Queue Management', href: '/calendar', icon: QueueListIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Users', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
    { name: 'Queue Dashboard', href: '/queue-dashboard', icon: ChartBarIcon, roles: ['AdminLite'] },
    { name: 'Queue Grabber', href: '/queue-grabber', icon: QueueListIcon, roles: ['AdminLite'] },
    { name: 'Report Day', href: '/report-day', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Report Day Dashboard', href: '/report-day-dashboard', icon: ChartBarIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Documentation & License', href: '/profile', icon: DocumentTextIcon, roles: ['admin', 'RC', 'user', 'AdminLite', 'Council'] },
  ]
  
  const mainNavigation = allNavigation.filter(item => item.roles.includes(user?.role))
  const secondaryNavigation = [
    { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
    { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, onClick: () => { authService.logout(); navigate('/login') }, roles: ['admin', 'RC', 'user'] },
  ].filter(item => item.roles.includes(user?.role))
  
  // NavItem Component
  const NavItem = ({ item, isSecondary = false, onClose, isCollapsed, iconSize, fontSize }) => {
    const location = useLocation()
    const isActive = location.pathname === item.href
    
    if (item.onClick) {
      return (
        <Box 
          as="button" 
          w="full" 
          onClick={() => { item.onClick(); onClose?.(); }} 
          position="relative"
          my="1"
        >
          <WhitePillSelector isActive={false} isCollapsed={isCollapsed} />
          <NavItemContent
            item={item}
            isActive={false}
            isCollapsed={isCollapsed}
            iconSize={iconSize}
            fontSize={fontSize}
            isSecondary={isSecondary}
          />
        </Box>
      )
    }
    
    return (
      <NavLink to={item.href} className="w-full" onClick={() => onClose?.()}>
        <Box
          position="relative"
          my="1"
          overflow="visible"
        >
          <WhitePillSelector isActive={isActive} isCollapsed={isCollapsed} />
          <NavItemContent
            item={item}
            isActive={isActive}
            isCollapsed={isCollapsed}
            iconSize={iconSize}
            fontSize={fontSize}
            isSecondary={isSecondary}
          />
        </Box>
      </NavLink>
    )
  }
  
  const SidebarContent = ({ onClose: onDrawerClose = () => {}, isMobile = false }) => (
    <Box
      ref={containerRef}
      bg={sidebarBg}
      color="white"
      py={spacing}
      px={isCollapsed && !isMobile ? 2 : paddingX}
      position="relative"
      transition="all 0.28s ease-in-out"
      w={isCollapsed && !isMobile ? collapsedWidth : sidebarWidth}
      borderRadius="24px"
      boxShadow="xl"
      border="1px solid"
      borderColor={borderColor}
      onMouseEnter={!isMobile ? () => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current)
        setIsCollapsed(false)
      } : undefined}
      onMouseLeave={!isMobile ? () => {
        timeoutRef.current = setTimeout(() => {
          setIsCollapsed(true)
        }, 1000)
      } : undefined}
      h="100%"
      overflowY="auto"
      overflowX="visible"
      sx={{
        scrollbarWidth: 'none',
        msOverflowStyle: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
      }}
      css={{ scrollBehavior: 'smooth', WebkitOverflowScrolling: 'touch' }}
    >
      {/* Content */}
      <Flex direction="column" minH="full">
        {/* Logo */}
        <Flex
          justify="center"
          align="center"
          mb={4}
          overflow="hidden"
          transition="all 0.2s ease-in-out"
          py={2}
        >
          <Image
            boxSize={isCollapsed && !isMobile ? '32px' : logoSize}
            src={Logo}
            alt="FLAME Logo"
            fallbackSrc="https://via.placeholder.com/80"
            bg="white"
            borderRadius="xl"
            objectFit="contain"
            transition="transform 0.2s ease-in-out"
            _hover={{ transform: "scale(1.04)" }}
          />
        </Flex>
        
        {/* Navigation */}
        <VStack spacing={0} align='stretch' flex="1" minH={0}>
          {!(isCollapsed && !isMobile) && (
            <Text 
              fontSize="2xs" 
              color="whiteAlpha.700" 
              textTransform="uppercase" 
              letterSpacing="wider" 
              mb={2} 
              textAlign="center"
              px={2}
            >
              Main Menu
            </Text>
          )}
          <Box>
            {mainNavigation.map(item => (
              <NavItem
                key={item.name}
                item={item}
                onClose={onDrawerClose}
                isCollapsed={isCollapsed && !isMobile}
                iconSize={iconSize}
                fontSize={fontSize}
              />
            ))}
          </Box>
          
          <Box mt="auto">
            <Divider my={spacing} borderColor="whiteAlpha.300" opacity="0.5" />
            {!(isCollapsed && !isMobile) && (
              <Text 
                fontSize="xs" 
                color="whiteAlpha.700" 
                textTransform="uppercase" 
                letterSpacing="wider" 
                mb={2}
                px={2}
              >
                System
              </Text>
            )}
            {secondaryNavigation.map(item => (
              <NavItem
                key={item.name}
                item={item}
                isSecondary
                onClose={onDrawerClose}
                isCollapsed={isCollapsed && !isMobile}
                iconSize={iconSize}
                fontSize={fontSize}
              />
            ))}
          </Box>
        </VStack>
      </Flex>
    </Box>
  )
  
  const MobileMenuButton = () => (
    <Portal>
      <IconButton
        display={{ base: 'flex', md: 'none' }}
        onClick={onOpen}
        variant="ghost"
        position="fixed"
        top="50px"
        left="16px"
        zIndex="13"
        icon={<Bars3Icon className="h-6 w-6" color={useColorModeValue('black', 'white')} />}
        aria-label="Open menu"
        color="black"
        _hover={{ 
          bg: useColorModeValue('whiteAlpha.200', 'whiteAlpha.200'),
          transform: 'scale(1.05)'
        }}
        transition="all 0.2s ease-out"
      />
    </Portal>
  )
  
  return (
    <>
      <MobileMenuButton />
      <Box
        as="aside"
        transition="all 0.2s"
        w={isCollapsed ? collapsedWidth : sidebarWidth}
        display={{ base: 'none', md: 'block' }}
        m={margin}
        h="calc(100vh - 2 * var(--chakra-space-4))"
        overflow="visible"
        position="relative"
      >
        <SidebarContent />
      </Box>
      {/* Mobile Drawer */}
      <Box display={{ base: 'block', md: 'none' }}>
        <Drawer isOpen={isOpen} placement="left" onClose={onClose} size="md">
          <DrawerOverlay />
          <DrawerContent bg="transparent" pt={margin} pb={margin} pl={margin}>
            <DrawerCloseButton color="white" />
            <SidebarContent onClose={onClose} isMobile={true} />
          </DrawerContent>
        </Drawer>
      </Box>
    </>
  )
}

export default Sidebar